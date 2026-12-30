import "server-only"

import { Prisma } from "@prisma/client"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { CRYPTO_NEEDS_REVIEW_STATUS } from "@/lib/billing/crypto-payment-status"
import {
    getCryptoIntervalForStripePriceId,
    getCryptoPrice,
    isValidCryptoProduct,
    isValidCryptoTier,
    type CryptoInterval,
} from "@/lib/billing/crypto-prices"
import { getUserBillingState } from "@/lib/data/user"
import { sendCryptoPaymentConfirmationEmail, sendCryptoPaymentReviewEmail } from "@/lib/email/send"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { recordRetentionCut } from "@/lib/services/form/retention-notice"

import { getCryptoPeriodEnd } from "./crypto-subscription"
import { BillingDowngradeService } from "./downgrade"
import { createCryptoSubscription, findConflictingStripeSubscription } from "./subscription-sync"

const logger = createLogger("CryptoActivation")

// Terminal statuses. A refund is the sole higher-precedence transition and may
// supersede another terminal status (most importantly `finished`).
export const CRYPTO_TERMINAL_STATUSES = ["finished", "failed", "refunded", "expired"] as const

export type ActivatableCryptoPayment = {
    id: string
    userId: string
    orderId: string
    product: string
    tier: string
    planPriceId: string
    priceAmount: number
}

/** Provider data written with the status transition. */
export type CryptoPaymentUpdate = {
    status: string
    nowPaymentId?: string
    payCurrency?: string
    payAmount?: number
    actuallyPaid?: number | null
}

/**
 * Why a paid invoice is held: a live card subscription, or a change of plan
 * whose remaining paid time cannot be valued because the old plan's price is
 * unknown.
 */
type CryptoHoldReason = "subscription_conflict" | "plan_change_unpriced"

export type CryptoActivationOutcome =
    | { kind: "activated"; periodEnd: Date; interval: CryptoInterval }
    | {
          kind: "held"
          firstHold: boolean
          reason: CryptoHoldReason
          /** The subscription row standing in the way. */
          conflict: { id: string; status: string }
      }
    | { kind: "skipped" }

/**
 * The billing interval is encoded in the Stripe price id stored at checkout.
 * Crypto has no recurring billing, so this is the only durable record of which
 * period length was purchased. Unknown ids fall back to yearly: every
 * pre-interval-support invoice was yearly, and over-granting beats blocking a
 * paid activation.
 */
function resolveInterval(payment: ActivatableCryptoPayment): CryptoInterval {
    const interval = getCryptoIntervalForStripePriceId(payment.planPriceId)
    if (interval) return interval
    logger.error("Unrecognized crypto planPriceId — defaulting to yearly period", undefined, {
        paymentId: payment.id,
        planPriceId: payment.planPriceId,
    })
    return "yearly"
}

/** The yearly price of a plan, or null when it is not known. */
function yearlyPriceUsd(product: string, tier: string): number | null {
    if (!isValidCryptoProduct(product) || !isValidCryptoTier(tier)) return null
    return getCryptoPrice(product, tier, "yearly")?.usdAmount ?? null
}

/**
 * End of the period a payment buys while another crypto period is running.
 * Renewing the same plan adds the new period to the end of the current one.
 * Changing plans starts the new period now and converts the remaining time by
 * price, so time paid for a cheap plan buys less of an expensive one and the
 * other way round. Both plans count at their yearly price, because renewals can
 * mix monthly and yearly payments in one remaining period. Null when the
 * remaining time cannot be valued.
 */
function getPeriodEndAfterRunning(
    payment: ActivatableCryptoPayment,
    interval: CryptoInterval,
    running: { currentPeriodEnd: Date; product: string; tier: string; providerPriceId: string | null },
    now: Date,
): Date | null {
    if (running.product === payment.product && running.tier === payment.tier) {
        return getCryptoPeriodEnd(running.currentPeriodEnd, interval)
    }
    // A retired price id: today's price says nothing about what was paid.
    if (!running.providerPriceId || !getCryptoIntervalForStripePriceId(running.providerPriceId)) return null
    const oldPrice = yearlyPriceUsd(running.product, running.tier)
    const newPrice = yearlyPriceUsd(payment.product, payment.tier)
    if (!oldPrice || !newPrice) return null

    const remainingMs = running.currentPeriodEnd.getTime() - now.getTime()
    return new Date(getCryptoPeriodEnd(now, interval).getTime() + Math.round((remainingMs * oldPrice) / newPrice))
}

/**
 * Activate a paid crypto invoice, or hold it for review when the user still
 * has a live (or dunning) Stripe subscription that a crypto plan must not
 * silently supersede, or when the remaining time of their current crypto plan
 * cannot be converted. Used by the NOWPayments webhook, the daily re-check of
 * held payments, and the admin "activate held payment" action
 * (`ignoreConflict`, after support has resolved the reason for the hold).
 *
 * Single Serializable transaction across CryptoPayment, User, and the
 * canonical Subscription row, so concurrent activations for the same user
 * cannot both observe "no active subs". Side effects (downgrade cancel,
 * emails, analytics) run after commit and never undo the activation. Callers
 * flush PostHog.
 */
export async function activateCryptoPayment(
    payment: ActivatableCryptoPayment,
    update: CryptoPaymentUpdate,
    opts: { ignoreConflict?: boolean } = {},
): Promise<CryptoActivationOutcome> {
    const interval = resolveInterval(payment)
    const now = new Date()
    const providerData = {
        ...(update.nowPaymentId !== undefined && { nowPaymentId: update.nowPaymentId }),
        ...(update.payCurrency !== undefined && { payCurrency: update.payCurrency }),
        ...(update.payAmount !== undefined && { payAmount: update.payAmount }),
        ...(update.actuallyPaid !== undefined && { actuallyPaid: update.actuallyPaid }),
    }

    // One invoice can receive several payments. When the first one expired or
    // failed, a later one may still pay it, but only `finished` proves that:
    // `confirmed` or `sending` could be a delayed event of the failed payment.
    const closedStatuses: readonly string[] =
        update.status === "finished" ? ["finished", "refunded"] : CRYPTO_TERMINAL_STATUSES

    const outcome = await prisma.$transaction(
        async (tx): Promise<CryptoActivationOutcome> => {
            const hold = async (
                reason: CryptoHoldReason,
                conflict: { id: string; status: string },
            ): Promise<CryptoActivationOutcome> => {
                // Only the first transition into review notifies and is tracked.
                const held = await tx.cryptoPayment.updateMany({
                    where: {
                        id: payment.id,
                        status: { notIn: [...closedStatuses, CRYPTO_NEEDS_REVIEW_STATUS] },
                    },
                    data: { ...providerData, status: CRYPTO_NEEDS_REVIEW_STATUS },
                })
                if (held.count > 0) return { kind: "held", firstHold: true, reason, conflict }
                const current = await tx.cryptoPayment.findUnique({
                    where: { id: payment.id },
                    select: { status: true },
                })
                return current?.status === CRYPTO_NEEDS_REVIEW_STATUS
                    ? { kind: "held", firstHold: false, reason, conflict }
                    : { kind: "skipped" }
            }

            const conflict = opts.ignoreConflict ? null : await findConflictingStripeSubscription(tx, payment.userId)
            if (conflict) return hold("subscription_conflict", conflict)

            // Crypto has no auto-renewal: paying again while a crypto period is
            // still running must not forfeit the remainder of that period.
            const running = await tx.subscription.findFirst({
                where: {
                    userId: payment.userId,
                    organizationId: null,
                    provider: "crypto",
                    status: "active",
                    providerSubscriptionId: { not: `crypto_${payment.orderId}` },
                    currentPeriodEnd: { gt: now },
                },
                orderBy: { currentPeriodEnd: "desc" },
                select: {
                    id: true,
                    status: true,
                    currentPeriodEnd: true,
                    product: true,
                    tier: true,
                    providerPriceId: true,
                },
            })
            let periodEnd = getCryptoPeriodEnd(now, interval)
            if (running?.currentPeriodEnd) {
                const currentPeriodEnd = running.currentPeriodEnd
                const converted = getPeriodEndAfterRunning(payment, interval, { ...running, currentPeriodEnd }, now)
                if (!converted && !opts.ignoreConflict) {
                    return hold("plan_change_unpriced", { id: running.id, status: running.status })
                }
                // Activated by support without a known price: keep all of the
                // remaining time rather than take away time already paid for.
                periodEnd = converted ?? getCryptoPeriodEnd(currentPeriodEnd, interval)
            }

            // Conditional transition, so a refund committed in the meantime wins and
            // a stale success event cannot reactivate it. `periodEnd` is set by the
            // activation itself, which must happen once per invoice: a second run
            // would no longer see the period it already carried over.
            const result = await tx.cryptoPayment.updateMany({
                where: {
                    id: payment.id,
                    status: { notIn: [...closedStatuses] },
                    periodEnd: null,
                },
                data: {
                    ...providerData,
                    status: update.status,
                    periodStart: now,
                    periodEnd,
                },
            })
            if (result.count === 0) return { kind: "skipped" }

            await tx.user.update({
                where: { id: payment.userId },
                data: { paymentMethod: "crypto" },
            })
            if (running) {
                await recordRetentionCut(tx, { userId: payment.userId, organizationId: null }, running, payment)
            }
            await createCryptoSubscription(
                tx,
                payment.userId,
                payment.product,
                payment.tier,
                now,
                periodEnd,
                payment.orderId,
                payment.planPriceId,
            )
            return { kind: "activated", periodEnd, interval }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )

    if (outcome.kind === "activated") {
        await postActivationSideEffects(payment, outcome.periodEnd, outcome.interval)
    } else if (outcome.kind === "held" && outcome.firstHold) {
        await postHoldSideEffects(payment, outcome.reason, outcome.conflict)
    }
    return outcome
}

/**
 * Non-critical side effects after a successful activation. Failures here are
 * logged and never undo the committed activation.
 */
async function postActivationSideEffects(
    payment: ActivatableCryptoPayment,
    periodEnd: Date,
    interval: CryptoInterval,
): Promise<void> {
    try {
        await BillingDowngradeService.cancelDowngrade(payment.userId)
    } catch (error) {
        logger.error("Failed to cancel downgrade after crypto activation", error)
    }

    try {
        const user = await getUserBillingState(payment.userId)
        if (user?.email) {
            await sendCryptoPaymentConfirmationEmail(user.email, {
                product: payment.product,
                tier: payment.tier,
                periodEnd,
            })
        }
    } catch (emailError) {
        logger.error("Failed to send crypto confirmation email", emailError)
    }

    // Authoritative, ad-blocker-proof revenue event (server-side).
    trackServerEvent(payment.userId, "subscription_activated", {
        provider: "crypto",
        product: payment.product,
        tier: payment.tier,
        frequency: interval,
        amount: payment.priceAmount,
        billing_reason: "new",
        order_id: payment.orderId,
    })
    // Crypto-lifecycle alias so the crypto funnel (created → paid/expired) is
    // self-contained without mixing in card purchases.
    trackServerEvent(payment.userId, "crypto_invoice_paid", {
        product: payment.product,
        tier: payment.tier,
        amount: payment.priceAmount,
        order_id: payment.orderId,
    })

    logger.info("Crypto subscription activated", {
        userId: payment.userId,
        product: payment.product,
        tier: payment.tier,
        periodEnd: periodEnd.toISOString(),
    })
}

/** First transition into review: alert ops, track it, and tell the user. */
async function postHoldSideEffects(
    payment: ActivatableCryptoPayment,
    reason: CryptoHoldReason,
    conflict: { id: string; status: string },
): Promise<void> {
    logger.error("Crypto payment held for manual review", undefined, {
        reason,
        paymentId: payment.id,
        orderId: payment.orderId,
        userId: payment.userId,
        conflictingSubscriptionRowId: conflict.id,
        conflictingStatus: conflict.status,
    })
    trackServerEvent(payment.userId, "purchase_failed", {
        provider: "crypto",
        product: payment.product,
        tier: payment.tier,
        amount: payment.priceAmount,
        currency: "usd",
        failure_reason: reason,
        order_id: payment.orderId,
    })

    try {
        const user = await getUserBillingState(payment.userId)
        if (user?.email) {
            await sendCryptoPaymentReviewEmail(user.email, { product: payment.product, tier: payment.tier, reason })
        }
    } catch (error) {
        logger.error("Failed to send crypto payment review email", error, { paymentId: payment.id })
    }
}

/**
 * Daily re-check of payments held for review: activate each one whose reason
 * for the hold is gone (the other subscription has ended). NOWPayments sends nothing
 * after `finished`, so without this a held payment would wait forever.
 */
export async function recheckHeldCryptoPayments(limit = 50): Promise<{
    checked: number
    activated: number
    errors: number
}> {
    const held = await prisma.cryptoPayment.findMany({
        where: { status: CRYPTO_NEEDS_REVIEW_STATUS },
        select: {
            id: true,
            userId: true,
            orderId: true,
            product: true,
            tier: true,
            planPriceId: true,
            priceAmount: true,
        },
        orderBy: { updatedAt: "asc" },
        take: limit,
    })

    let activated = 0
    let errors = 0
    for (const payment of held) {
        try {
            const outcome = await activateCryptoPayment(payment, { status: "finished" })
            if (outcome.kind === "activated") activated++
        } catch (error) {
            errors++
            logger.error("Failed to re-check held crypto payment", error, { paymentId: payment.id })
        }
    }

    if (held.length > 0) {
        logger.info("Re-checked held crypto payments", { checked: held.length, activated, errors })
    }
    return { checked: held.length, activated, errors }
}
