import "server-only"
import { captureServerEvent, flushPostHog } from "@/lib/analytics/posthog.server"
import { monthlyListPriceUsd } from "@/lib/billing/mrr"
import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { DAY_MS } from "@/lib/constants"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"

const logger = createLogger("CronBusinessSnapshot")

/**
 * Emit the daily `business_snapshot` event — DB facts (MRR, alias-active
 * users) that PostHog cannot observe directly. Fixed distinctId
 * "business_metrics": this is an operational metric, not a user event.
 */
export async function handleBusinessSnapshotCron(): Promise<{
    emitted: boolean
    mrrUsd: number
    aliasActiveUsers30d: number
    activeSubscriptions: number
    totalRegisteredUsers: number
}> {
    const [activeSubs, aliasActiveGroups, totalRegisteredUsers] = await Promise.all([
        prisma.subscription.findMany({
            where: {
                status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                // A prepaid crypto period that lapsed (past the one-day access
                // grace) is not revenue even before the billing cron expires it.
                OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: new Date(Date.now() - DAY_MS) } }],
                NOT: { user: { isAdmin: true } },
            },
            select: { provider: true, product: true, tier: true, seats: true, providerPriceId: true },
        }),
        // Distinct owners of aliases that received mail in the last 30 days.
        prisma.alias.groupBy({
            by: ["userId"],
            where: {
                userId: { not: null },
                lastEmailAt: { gt: new Date(Date.now() - 30 * DAY_MS) },
            },
        }),
        prisma.user.count(),
    ])

    // Manual grants give access but bring in no recurring revenue.
    const mrr = activeSubs.reduce((sum, sub) => sum + (sub.provider === "manual" ? 0 : monthlyListPriceUsd(sub)), 0)
    const mrrUsd = Math.round(mrr * 100) / 100

    const snapshot = {
        mrr_usd: mrrUsd,
        alias_active_users_30d: aliasActiveGroups.length,
        active_subscriptions: activeSubs.length,
        total_registered_users: totalRegisteredUsers,
        snapshot_date: new Date().toISOString().slice(0, 10),
    }

    captureServerEvent("business_metrics", "business_snapshot", snapshot)
    // Cron context: flush before the route responds so the serverless runtime
    // can't kill the in-flight request.
    await flushPostHog()

    logger.info("Business snapshot emitted", snapshot)
    return {
        emitted: true,
        mrrUsd,
        aliasActiveUsers30d: aliasActiveGroups.length,
        activeSubscriptions: activeSubs.length,
        totalRegisteredUsers,
    }
}
