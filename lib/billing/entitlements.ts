import "server-only"

/**
 * Entitlement Resolution Layer
 *
 * Resolves a user's effective entitlements by querying their active subscriptions
 * in the canonical Subscription table.
 *
 * This module is the runtime bridge between the Subscription table and
 * the canonical PLAN_ENTITLEMENTS config in config/plans.ts.
 */

import type { PaidTier } from "@/config/plans"
import { ENTITLING_SUBSCRIPTION_STATUSES, resolveTierForProduct } from "@/lib/billing/subscription-entitlement"
import { prisma } from "@/lib/prisma"

type EffectiveTiers = {
    alias: "free" | PaidTier
    drop: "free" | PaidTier
    form: "free" | PaidTier
}

/**
 * Resolve a user's effective tiers across alias, drop, and form products.
 */
export async function getEffectiveTiers(userId: string | null): Promise<EffectiveTiers> {
    // A null userId means an org-owned resource whose creating user was deleted
    // (userId SetNull). There is no individual owner to derive entitlements from,
    // so fall back to free tier here; org-plan entitlements for such resources
    // are resolved via the org scope, not this per-user helper.
    if (!userId) {
        return { alias: "free", drop: "free", form: "free" }
    }

    const [subscriptions, user] = await Promise.all([
        prisma.subscription.findMany({
            where: {
                status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                // Personal subs OR subs owned by any org the user is a member of
                // (seat-based inheritance): a member inherits the org's plan.
                OR: [{ userId, organizationId: null }, { organization: { members: { some: { userId } } } }],
            },
            select: {
                status: true,
                product: true,
                tier: true,
                currentPeriodEnd: true,
            },
        }),
        prisma.user.findUnique({
            where: { id: userId },
            select: { referralPlusUntil: true },
        }),
    ])

    const context = { subscriptions, referralPlusUntil: user?.referralPlusUntil }
    return {
        alias: resolveTierForProduct(context, "alias"),
        drop: resolveTierForProduct(context, "drop"),
        form: resolveTierForProduct(context, "form"),
    }
}
