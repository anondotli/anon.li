import "server-only"

import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { prisma } from "@/lib/prisma"

export async function createCryptoPayment(data: {
    nowPaymentId: string
    invoiceId: string
    orderId: string
    payAmount: number
    payCurrency: string
    priceAmount: number
    priceCurrency: string
    product: string
    tier: string
    planPriceId: string
    status: string
    userId: string
}) {
    return await prisma.cryptoPayment.create({
        data,
    })
}

export type RecoverableCryptoInvoice = {
    id: string
    orderId: string
    userId: string
    product: string
    tier: string
    priceAmount: number
    payCurrency: string
    createdAt: Date
    status: "waiting" | "expired"
    user: {
        email: string
        /** Active/trialing personal subscriptions (at most one, existence check). */
        subscriptions: { id: string }[]
        /** The user's newest waiting/finished crypto payment (at most one). */
        cryptoPayments: { id: string; status: string; createdAt: Date }[]
    } | null
}

/**
 * Returns recoverable `waiting` and `expired` crypto invoices in the given
 * window. Expired rows stay eligible until their notification is durably
 * deduplicated, so a transient email failure can be retried on the next run.
 *
 * Handled rows are deduplicated in Redis rather than the DB, so they stay in
 * the window for up to 30 days. The batch is therefore filled from both ends:
 * the oldest `waiting` invoices first (expiry candidates, which would starve
 * behind newer rows), then the newest invoices (fresh reminders, which would
 * starve behind old handled rows under oldest-first).
 *
 * `createdAfter` bounds notifications only, never expiry: the oldest-waiting
 * half ignores it. NOWPayments sends no callback for an invoice the buyer
 * never opened a payment on, so a `waiting` row that outlived the window
 * (e.g. while the cron was down) would otherwise stay `waiting` forever.
 */
export async function getRecoverableCryptoInvoices(opts: {
    createdBefore: Date
    createdAfter: Date
    limit: number
}): Promise<RecoverableCryptoInvoice[]> {
    const where = {
        status: { in: ["waiting", "expired"] },
        createdAt: { gte: opts.createdAfter, lt: opts.createdBefore },
    }
    // Recovery context: the cron must not nudge users who already converted
    // (active personal subscription or a newer finished payment) or who have
    // since opened a newer invoice.
    const include = {
        user: {
            select: {
                email: true,
                subscriptions: {
                    where: { organizationId: null, status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] } },
                    select: { id: true },
                    take: 1,
                },
                cryptoPayments: {
                    where: { status: { in: ["waiting", "finished"] } },
                    select: { id: true, status: true, createdAt: true },
                    orderBy: { createdAt: "desc" as const },
                    take: 1,
                },
            },
        },
    }
    const [oldestWaiting, newest] = await Promise.all([
        prisma.cryptoPayment.findMany({
            where: { status: "waiting", createdAt: { lt: opts.createdBefore } },
            include,
            orderBy: { createdAt: "asc" },
            take: Math.ceil(opts.limit / 2),
        }),
        prisma.cryptoPayment.findMany({
            where,
            include,
            orderBy: { createdAt: "desc" },
            take: opts.limit,
        }),
    ])

    const seen = new Set<string>()
    const rows = [...oldestWaiting, ...newest].filter((row) => {
        if (seen.has(row.id)) return false
        seen.add(row.id)
        return true
    })
    return rows.slice(0, opts.limit) as RecoverableCryptoInvoice[]
}

/**
 * Marks a stuck crypto invoice as expired. Guarded by the current status so
 * a late IPN that flipped the row to `finished` won't get overwritten.
 */
export async function expireCryptoInvoice(id: string) {
    return await prisma.cryptoPayment.updateMany({
        where: { id, status: "waiting" },
        data: { status: "expired" },
    })
}

/** Status, product, and tier of the user's crypto payment for `orderId`, or null if it isn't theirs. */
export async function getCryptoPaymentStatus(orderId: string, userId: string) {
    return prisma.cryptoPayment.findFirst({
        where: { orderId, userId },
        select: {
            status: true,
            product: true,
            tier: true,
        },
    })
}
