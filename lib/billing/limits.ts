import {
    ALIAS_LIMITS,
    STORAGE_LIMITS,
    DROP_SIZE_LIMITS,
    EXPIRY_LIMITS,
    DROP_FEATURES,
    PLAN_ENTITLEMENTS,
    type AliasEntitlements,
    type FormEntitlements,
    type PaidTier,
    type Product,
} from "@/config/plans"
import { UpgradeRequiredError, type UpgradeRequiredDetails } from "@/lib/errors"

import { getEffectiveTiers } from "./entitlements"
import {
    hasActiveReferralPlus,
    higherTier,
    isEntitlingSubscription,
    resolveTierForProduct,
    type EntitlementCheckable,
    type UserSub,
} from "./subscription-entitlement"

export type { SubscriptionLike, UserSub } from "./subscription-entitlement"

type DropFeatures = (typeof DROP_FEATURES)[keyof typeof DROP_FEATURES]
type DropLimits = {
    maxStorage: number
    maxFileSize: number
    maxExpiry: number
    downloadLimits: boolean
    features: DropFeatures
}

/**
 * The tier a user holds for ONE product (bundle/business count for every
 * product; referral Plus tops up). Use this — not {@link getEffectiveTier} —
 * wherever a limit belongs to a specific product, e.g. a route's API quota.
 */
export function getProductTier(user: UserSub | null | undefined, product: Product): "free" | PaidTier {
    return resolveTierForProduct(user, product)
}

export function getPlanLimits(user?: UserSub | null): AliasEntitlements {
    const tier = resolveTierForProduct(user, "alias")
    return tier === "free" ? ALIAS_LIMITS.free : ALIAS_LIMITS[tier]
}

/**
 * Purchase-first Teams gate. An org with no active Business subscription is a
 * zero-capacity workspace: members create and manage resources on their personal
 * account until the team subscribes. Call this in the ORG branch of every
 * resource-creation path (alias/recipient/domain/drop/form) before checking the
 * numeric limit. The org is "subscribed" only while one of its rows passes the
 * shared {@link isEntitlingSubscription} check (entitling status AND period not
 * lapsed past the access grace) — the same definition the team page, seat limit
 * and member entitlement inheritance use, so a lapsed-but-still-"active" row
 * can't keep unlocking org creation.
 */
export function assertOrgPlanActive<S extends EntitlementCheckable>(
    orgCtx: { subscriptions: S[] },
    resourceLabel: string,
    scope: UpgradeRequiredDetails["scope"],
): void {
    if (!orgCtx.subscriptions.some((sub) => isEntitlingSubscription(sub))) {
        throw new UpgradeRequiredError(
            `Your team needs a Business subscription to create team ${resourceLabel}. ` +
                `Subscribe from the Team page, or switch to your personal account to manage your own.`,
            { scope, currentTier: "free", suggestedTier: "pro" },
        )
    }
}

/**
 * Effective Drop storage for a user: the greater of the plan limit and the
 * per-user `storageLimit` column. The column is an admin-grantable floor — a
 * staff grant raises capacity but never undercuts a paid plan — and defaults to
 * the free limit, so it's a no-op until set.
 */
export function effectiveStorageLimit(planMaxStorage: number, storageLimitColumn?: bigint | number | null): number {
    return Math.max(planMaxStorage, Number(storageLimitColumn ?? 0))
}

export function getDropLimits(user?: UserSub | null): DropLimits {
    const tier = resolveTierForProduct(user, "drop")
    if (tier === "free") {
        return {
            maxStorage: STORAGE_LIMITS.free,
            maxFileSize: DROP_SIZE_LIMITS.free,
            maxExpiry: EXPIRY_LIMITS.free,
            downloadLimits: DROP_FEATURES.free.downloadLimits,
            features: DROP_FEATURES.free,
        }
    }
    return {
        maxStorage: STORAGE_LIMITS[tier],
        maxFileSize: DROP_SIZE_LIMITS[tier],
        maxExpiry: EXPIRY_LIMITS[tier],
        downloadLimits: DROP_FEATURES[tier].downloadLimits,
        features: DROP_FEATURES[tier],
    }
}

export async function getFormLimitsAsync(userId: string | null): Promise<FormEntitlements> {
    const tiers = await getEffectiveTiers(userId)
    return PLAN_ENTITLEMENTS.form[tiers.form]
}

/**
 * Get the highest paid tier a user has across any product.
 */
export function getEffectiveTier(user?: UserSub | null): "free" | PaidTier {
    let best: "free" | PaidTier = "free"
    for (const sub of user?.subscriptions ?? []) {
        if (!isEntitlingSubscription(sub)) continue
        if (sub.tier !== "plus" && sub.tier !== "pro") continue
        best = higherTier(best, sub.tier)
    }
    if (hasActiveReferralPlus(user)) best = higherTier(best, "plus")
    return best
}

/**
 * Get recipient limit for a user based on their subscription.
 * Recipients are verified email addresses that aliases can forward to.
 */
export function getRecipientLimit(user?: UserSub | null): number {
    return getPlanLimits(user).recipients
}
