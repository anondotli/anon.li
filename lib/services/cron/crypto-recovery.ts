import "server-only"

import type { Redis } from "@upstash/redis"

import { captureServerEvent, flushPostHog } from "@/lib/analytics/posthog.server"
import { DAY_MS, HOUR_MS } from "@/lib/constants"
import { getRecoverableCryptoInvoices, type RecoverableCryptoInvoice } from "@/lib/data/crypto-payment"
import { sendCryptoInvoiceExpiredEmail, sendCryptoInvoiceReminderEmail } from "@/lib/email/send"
import { getRedis } from "@/lib/infra/redis"
import { createLogger } from "@/lib/logger"
import { expireCryptoInvoice } from "@/lib/services/billing/crypto-invoice"

const logger = createLogger("CronCryptoRecovery")

// Crypto payments that are going to happen usually happen within the first
// couple of hours, so younger invoices are left alone. The job runs once a day
// (01:00 UTC): the reminder goes out on the first run at least this long after
// checkout, which can be about a day later.
const REMINDER_THRESHOLD_HOURS = 2
const EXPIRY_THRESHOLD_DAYS = 7
const MAX_PER_RUN = 100

/**
 * Recovery emails go only to users who still haven't paid, and only for their
 * newest open invoice: skip users with an active/trialing personal
 * subscription, and invoices superseded by a newer waiting or finished
 * payment (a retry, or a successful checkout).
 */
function shouldSuppressRecoveryEmail(invoice: RecoverableCryptoInvoice): boolean {
    if (!invoice.user) return true
    if (invoice.user.subscriptions.length > 0) return true
    const latest = invoice.user.cryptoPayments[0]
    return Boolean(latest && latest.id !== invoice.id && latest.createdAt.getTime() >= invoice.createdAt.getTime())
}

async function markHandled(redisClient: Redis, dedupeKey: string, ttlSeconds: number): Promise<void> {
    try {
        await redisClient.set(dedupeKey, "1", { ex: ttlSeconds })
    } catch (error) {
        logger.warn("Failed to persist suppressed dedupe key", { dedupeKey, error })
    }
}

export async function handleCryptoRecoveryCron(): Promise<{
    remindersSent: number
    expired: number
    expiredEmailsSent: number
    errors: number
}> {
    const redisClient = getRedis()
    const now = Date.now()
    const reminderCutoff = new Date(now - REMINDER_THRESHOLD_HOURS * HOUR_MS)
    const expiryCutoff = new Date(now - EXPIRY_THRESHOLD_DAYS * DAY_MS)
    const floorCutoff = new Date(now - 30 * DAY_MS)

    const invoices = await getRecoverableCryptoInvoices({
        createdBefore: reminderCutoff,
        createdAfter: floorCutoff,
        limit: MAX_PER_RUN,
    })

    let remindersSent = 0
    let expired = 0
    let expiredEmailsSent = 0
    let errors = 0

    for (const invoice of invoices) {
        const email = invoice.user?.email
        if (!email) continue

        const ageMs = now - invoice.createdAt.getTime()
        const hoursPending = Math.floor(ageMs / HOUR_MS)
        const isExpired = invoice.status === "expired" || invoice.createdAt < expiryCutoff
        // Waiting invoices older than the notification floor (left behind
        // while the cron was down) are still expired, just silently.
        const suppressEmail = shouldSuppressRecoveryEmail(invoice) || invoice.createdAt < floorCutoff

        if (isExpired) {
            const dedupeKey = `crypto-recovery:expired:${invoice.id}`
            let alreadySent: string | null = null
            try {
                alreadySent = await redisClient.get(dedupeKey)
            } catch (error) {
                logger.warn("Redis get failed - skipping invoice", { dedupeKey, error })
                errors++
                continue
            }
            if (alreadySent) continue

            try {
                if (invoice.status === "waiting") {
                    const flip = await expireCryptoInvoice(invoice.id)
                    if (flip.count === 0) {
                        continue
                    }
                    expired++
                    // Revenue instrumentation: NOWPayments IPNs don't always arrive
                    // for stale invoices, so this cron is often the only place the
                    // expiry is observed. Flushed once at the end of the run.
                    captureServerEvent(invoice.userId, "crypto_invoice_expired", {
                        product: invoice.product,
                        tier: invoice.tier,
                        amount: invoice.priceAmount,
                        order_id: invoice.orderId,
                        source: "cron",
                    })
                }

                if (suppressEmail) {
                    // Converted or superseded: no email, but mark handled so
                    // the row stops occupying batch slots.
                    await markHandled(redisClient, dedupeKey, 86400 * 90)
                    continue
                }

                const result = await sendCryptoInvoiceExpiredEmail(
                    email,
                    {
                        product: invoice.product,
                        tier: invoice.tier,
                        priceUsd: invoice.priceAmount,
                    },
                    `crypto-invoice-expired/${invoice.id}`,
                )
                if (result.success) {
                    expiredEmailsSent++
                    try {
                        await redisClient.set(dedupeKey, "1", { ex: 86400 * 90 })
                    } catch (error) {
                        logger.warn("Failed to persist expired dedupe key", { dedupeKey, error })
                        errors++
                    }
                } else {
                    errors++
                }
            } catch (error) {
                logger.error("Failed to recover crypto invoice", error, { invoiceId: invoice.id })
                errors++
            }
            continue
        }

        const dedupeKey = `crypto-recovery:reminder:${invoice.id}`
        let alreadySent: string | null = null
        try {
            alreadySent = await redisClient.get(dedupeKey)
        } catch (error) {
            logger.warn("Redis get failed - skipping invoice", { dedupeKey, error })
            errors++
            continue
        }
        if (alreadySent) continue

        if (suppressEmail) {
            await markHandled(redisClient, dedupeKey, 86400 * 7)
            continue
        }

        try {
            const result = await sendCryptoInvoiceReminderEmail(
                email,
                {
                    product: invoice.product,
                    tier: invoice.tier,
                    priceUsd: invoice.priceAmount,
                    payCurrency: invoice.payCurrency,
                    hoursPending,
                },
                `crypto-invoice-reminder/${invoice.id}`,
            )
            if (!result.success) {
                errors++
                continue
            }
            remindersSent++

            try {
                await redisClient.set(dedupeKey, "1", { ex: 86400 * 7 })
            } catch (error) {
                logger.warn("Failed to persist reminder dedupe key", { dedupeKey, error })
                errors++
            }
        } catch (error) {
            logger.error("Failed to send crypto invoice reminder", error, { invoiceId: invoice.id })
            errors++
        }
    }

    // Deliver any crypto_invoice_expired events captured during this run
    // before the cron route responds.
    await flushPostHog()

    return { remindersSent, expired, expiredEmailsSent, errors }
}
