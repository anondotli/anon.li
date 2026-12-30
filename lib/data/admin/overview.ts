import "server-only"

import { getUsdToEurRate } from "@/lib/billing/fx"
import { monthlyListPriceUsd } from "@/lib/billing/mrr"
import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { DAY_MS, HOUR_MS } from "@/lib/constants"
import { prisma } from "@/lib/prisma"

import { type SearchParams, parsePage, getStringParam, getPageMetadata, ADMIN_PAGE_SIZE } from "./shared"

/** Admin read models for the dashboard, storage operations and growth analytics. */

export async function getAdminDashboardStats() {
    const now = new Date()
    const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS)
    const sixtyDaysAgo = new Date(now.getTime() - 60 * DAY_MS)

    // New-this-period vs the period before, so KPI cards can show deltas.
    const createdBetween = (gte: Date, lt: Date) => ({ createdAt: { gte, lt } })
    const createdSince = (gte: Date) => ({ createdAt: { gte } })

    // Exclude records owned by an admin (staff testing) from analytics counts.
    // `NOT: { user: { isAdmin: true } }` keeps null-owner rows (anonymous drops,
    // or org rows whose creator was deleted) since they have no admin owner.
    const notAdminOwned = { NOT: { user: { isAdmin: true } } }

    const [
        totalUsers,
        activeUsers,
        bannedUsers,
        totalDrops,
        takenDownDrops,
        totalAliases,
        totalForms,
        takenDownForms,
        pendingReports,
        urgentReports,
        activeDeletionRequests,
        orphanedFiles,
        activeSubscriptions,
        waitingCryptoPayments,
        scheduledAliases,
        scheduledRecipients,
        scheduledDomains,
        storageStats,
        totalOrganizations,
        totalMembers,
        activeBusinessSubs,
        newUsers,
        prevUsers,
        newDrops,
        prevDrops,
        newAliases,
        prevAliases,
        newForms,
        prevForms,
    ] = await Promise.all([
        prisma.user.count({ where: { isAdmin: false } }),
        prisma.user.count({
            where: { updatedAt: { gte: thirtyDaysAgo }, isAdmin: false },
        }),
        prisma.user.count({
            where: { OR: [{ banned: true }, { banAliasCreation: true }, { banFileUpload: true }] },
        }),
        prisma.drop.count({ where: { deletedAt: null, ...notAdminOwned } }),
        prisma.drop.count({ where: { takenDown: true, ...notAdminOwned } }),
        prisma.alias.count({ where: { ...notAdminOwned } }),
        prisma.form.count({ where: { deletedAt: null, ...notAdminOwned } }),
        prisma.form.count({ where: { takenDown: true, ...notAdminOwned } }),
        prisma.abuseReport.count({ where: { status: "pending" } }),
        prisma.abuseReport.count({ where: { status: "pending", priority: { in: ["urgent", "high"] } } }),
        prisma.deletionRequest.count(),
        // Every file deletion is recorded here until storage confirms it. Count
        // only what a full daily cleanup has already failed to remove.
        prisma.orphanedFile.count({ where: { createdAt: { lt: new Date(now.getTime() - 26 * HOUR_MS) } } }),
        prisma.subscription.count({
            where: { status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] }, ...notAdminOwned },
        }),
        prisma.cryptoPayment.count({ where: { status: { in: ["waiting", "confirming"] } } }),
        prisma.alias.count({ where: { scheduledForRemovalAt: { not: null }, ...notAdminOwned } }),
        prisma.recipient.count({ where: { scheduledForRemovalAt: { not: null } } }),
        prisma.domain.count({ where: { scheduledForRemovalAt: { not: null } } }),
        prisma.dropFile.aggregate({
            where: {
                drop: {
                    deletedAt: null,
                    userId: { not: null },
                },
            },
            _sum: { size: true },
        }),
        prisma.organization.count(),
        prisma.member.count(),
        prisma.subscription.count({
            where: {
                organizationId: { not: null },
                status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                ...notAdminOwned,
            },
        }),
        prisma.user.count({ where: { ...createdSince(thirtyDaysAgo), isAdmin: false } }),
        prisma.user.count({ where: { ...createdBetween(sixtyDaysAgo, thirtyDaysAgo), isAdmin: false } }),
        prisma.drop.count({ where: { deletedAt: null, ...createdSince(thirtyDaysAgo), ...notAdminOwned } }),
        prisma.drop.count({
            where: { deletedAt: null, ...createdBetween(sixtyDaysAgo, thirtyDaysAgo), ...notAdminOwned },
        }),
        prisma.alias.count({ where: { ...createdSince(thirtyDaysAgo), ...notAdminOwned } }),
        prisma.alias.count({ where: { ...createdBetween(sixtyDaysAgo, thirtyDaysAgo), ...notAdminOwned } }),
        prisma.form.count({ where: { deletedAt: null, ...createdSince(thirtyDaysAgo), ...notAdminOwned } }),
        prisma.form.count({
            where: { deletedAt: null, ...createdBetween(sixtyDaysAgo, thirtyDaysAgo), ...notAdminOwned },
        }),
    ])

    // Percentage change of this period vs the previous, rounded; null when no
    // prior baseline exists (avoids a misleading "+100%").
    const delta = (current: number, previous: number): number | null =>
        previous === 0 ? null : Math.round(((current - previous) / previous) * 100)

    return {
        totalUsers,
        activeUsers,
        bannedUsers,
        totalDrops,
        takenDownDrops,
        totalAliases,
        totalForms,
        takenDownForms,
        pendingReports,
        urgentReports,
        activeDeletionRequests,
        orphanedFiles,
        activeSubscriptions,
        waitingCryptoPayments,
        scheduledRemovals: scheduledAliases + scheduledRecipients + scheduledDomains,
        totalStorage: storageStats._sum.size ?? BigInt(0),
        totalOrganizations,
        totalMembers,
        activeBusinessSubs,
        deltas: {
            users: delta(newUsers, prevUsers),
            drops: delta(newDrops, prevDrops),
            aliases: delta(newAliases, prevAliases),
            forms: delta(newForms, prevForms),
        },
    }
}

export async function getAdminStorageOps(searchParams: SearchParams) {
    const page = parsePage(getStringParam(searchParams, "page"))

    const [orphanedFiles, total, oldest] = await Promise.all([
        prisma.orphanedFile.findMany({
            select: { id: true, createdAt: true },
            orderBy: { createdAt: "asc" },
            skip: (page - 1) * ADMIN_PAGE_SIZE,
            take: ADMIN_PAGE_SIZE,
        }),
        prisma.orphanedFile.count(),
        prisma.orphanedFile.findFirst({
            select: { createdAt: true },
            orderBy: { createdAt: "asc" },
        }),
    ])

    return {
        orphanedFiles,
        oldestCreatedAt: oldest?.createdAt ?? null,
        total,
        ...getPageMetadata(total, page),
    }
}

const ANALYTICS_RANGES = new Set([7, 30, 90])

export function parseAnalyticsRange(value?: string): 7 | 30 | 90 {
    const n = parseInt(value || "30", 10)
    return (ANALYTICS_RANGES.has(n) ? n : 30) as 7 | 30 | 90
}

type DailyCountRow = { bucket: Date; count: bigint | number }

/** Buckets raw date_trunc rows into a gap-filled UTC day series of `days` length. */
function fillDailySeries(rows: DailyCountRow[], days: number): Map<string, number> {
    const counts = new Map<string, number>()
    for (const r of rows) {
        const key = new Date(r.bucket).toISOString().slice(0, 10)
        counts.set(key, Number(r.count))
    }
    const out = new Map<string, number>()
    const today = Date.now()
    for (let i = days - 1; i >= 0; i--) {
        const key = new Date(today - i * DAY_MS).toISOString().slice(0, 10)
        out.set(key, counts.get(key) ?? 0)
    }
    return out
}

/**
 * Daily creation counts per product entity over the trailing `days` window,
 * merged into a single dataset (one row per day) for multi-series charts.
 * Uses Postgres date_trunc on the mapped tables.
 */
export async function getAdminGrowthSeries(days: number) {
    const since = new Date(Date.now() - days * DAY_MS)

    const [users, drops, aliases, forms, submissions] = await Promise.all([
        prisma.$queryRaw<
            DailyCountRow[]
        >`SELECT date_trunc('day', "createdAt") AS bucket, count(*) AS count FROM "users" WHERE "createdAt" >= ${since} AND "isAdmin" = false GROUP BY bucket`,
        prisma.$queryRaw<
            DailyCountRow[]
        >`SELECT date_trunc('day', "createdAt") AS bucket, count(*) AS count FROM "drops" WHERE "createdAt" >= ${since} AND "deletedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "drops"."userId" AND u."isAdmin" = true) GROUP BY bucket`,
        prisma.$queryRaw<
            DailyCountRow[]
        >`SELECT date_trunc('day', "createdAt") AS bucket, count(*) AS count FROM "aliases" WHERE "createdAt" >= ${since} AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "aliases"."userId" AND u."isAdmin" = true) GROUP BY bucket`,
        prisma.$queryRaw<
            DailyCountRow[]
        >`SELECT date_trunc('day', "createdAt") AS bucket, count(*) AS count FROM "forms" WHERE "createdAt" >= ${since} AND "deletedAt" IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "forms"."userId" AND u."isAdmin" = true) GROUP BY bucket`,
        prisma.$queryRaw<
            DailyCountRow[]
        >`SELECT date_trunc('day', "createdAt") AS bucket, count(*) AS count FROM "form_submissions" WHERE "createdAt" >= ${since} AND NOT EXISTS (SELECT 1 FROM forms f JOIN users u ON u.id = f."userId" WHERE f.id = "form_submissions"."formId" AND u."isAdmin" = true) GROUP BY bucket`,
    ])

    const usersMap = fillDailySeries(users, days)
    const dropsMap = fillDailySeries(drops, days)
    const aliasesMap = fillDailySeries(aliases, days)
    const formsMap = fillDailySeries(forms, days)
    const submissionsMap = fillDailySeries(submissions, days)

    const points = [...usersMap.keys()].map((date) => ({
        date,
        users: usersMap.get(date) ?? 0,
        drops: dropsMap.get(date) ?? 0,
        aliases: aliasesMap.get(date) ?? 0,
        forms: formsMap.get(date) ?? 0,
        submissions: submissionsMap.get(date) ?? 0,
    }))

    const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0)

    return {
        range: days,
        points,
        totals: {
            users: sum(usersMap),
            drops: sum(dropsMap),
            aliases: sum(aliasesMap),
            forms: sum(formsMap),
            submissions: sum(submissionsMap),
        },
    }
}

/**
 * Revenue analytics: new subscriptions per day (by provider) + current
 * estimated MRR (from config pricing) broken down by product. List prices are
 * USD but Stripe settles in EUR, so MRR is reported in EUR at the ECB reference
 * rate, falling back to USD when no rate is available. Read-only — no billing
 * mutations.
 */
export async function getAdminRevenueSeries(days: number) {
    const since = new Date(Date.now() - days * DAY_MS)

    const [stripeRows, cryptoRows, active, usdToEurRate] = await Promise.all([
        prisma.$queryRaw<
            DailyCountRow[]
        >`SELECT date_trunc('day', "createdAt") AS bucket, count(*) AS count FROM "subscriptions" WHERE "createdAt" >= ${since} AND "provider" = 'stripe' AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "subscriptions"."userId" AND u."isAdmin" = true) GROUP BY bucket`,
        prisma.$queryRaw<
            DailyCountRow[]
        >`SELECT date_trunc('day', "createdAt") AS bucket, count(*) AS count FROM "subscriptions" WHERE "createdAt" >= ${since} AND "provider" = 'crypto' AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "subscriptions"."userId" AND u."isAdmin" = true) GROUP BY bucket`,
        prisma.subscription.findMany({
            where: {
                status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                NOT: { user: { isAdmin: true } },
                // A prepaid crypto period that lapsed (past the one-day access
                // grace) is not revenue even before the billing cron expires it.
                OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: new Date(Date.now() - DAY_MS) } }],
            },
            select: { provider: true, product: true, tier: true, seats: true, providerPriceId: true },
        }),
        getUsdToEurRate(),
    ])

    const stripeMap = fillDailySeries(stripeRows, days)
    const cryptoMap = fillDailySeries(cryptoRows, days)
    const points = [...stripeMap.keys()].map((date) => ({
        date,
        stripe: stripeMap.get(date) ?? 0,
        crypto: cryptoMap.get(date) ?? 0,
    }))

    const mrrByProduct: Record<string, number> = {}
    let currentMrr = 0
    for (const sub of active) {
        // Manual grants provide entitlements but do not represent recurring
        // revenue. Keep them in the active-subscription count, but not MRR.
        if (sub.provider === "manual") continue

        const price = monthlyListPriceUsd(sub)
        currentMrr += price
        mrrByProduct[sub.product] = (mrrByProduct[sub.product] ?? 0) + price
    }

    const toReported = (usd: number) => Math.round(usd * (usdToEurRate ?? 1) * 100) / 100

    return {
        range: days,
        points,
        currency: usdToEurRate === null ? ("USD" as const) : ("EUR" as const),
        usdToEurRate,
        currentMrr: toReported(currentMrr),
        mrrByProduct: Object.entries(mrrByProduct)
            .map(([product, mrr]) => ({ product, mrr: toReported(mrr) }))
            .sort((a, b) => b.mrr - a.mrr),
        activeSubscriptions: active.length,
    }
}
