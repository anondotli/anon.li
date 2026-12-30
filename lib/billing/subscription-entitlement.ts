import type { Prisma } from "@prisma/client"

import type { PaidTier, Product } from "@/config/plans"
import { DAY_MS } from "@/lib/constants"

/**
 * Single definition of "this subscription row currently entitles its owner"
 * — used for personal plan resolution (lib/billing/limits) and, critically, for team
 * (organization) subscriptions: the team page, the team-checkout duplicate
 * guard, the seat limit, member entitlement inheritance and the purchase-first
 * org gate (assertOrgPlanActive) must all agree, or a lapsed team plan can keep
 * unlocking one surface while another treats the team as unsubscribed.
 *
 * Pure (no prisma client import) so client-safe modules can share it.
 */

/** Subscription statuses that grant access (before the period-end check). */
export const ENTITLING_SUBSCRIPTION_STATUSES = ["active", "trialing"] as const

/** True when a subscription status is one that grants access. */
export function isEntitlingStatus(status: string): boolean {
    return (ENTITLING_SUBSCRIPTION_STATUSES as readonly string[]).includes(status)
}

/**
 * Access grace after `currentPeriodEnd` before a still-"active" row stops
 * entitling: absorbs renewal-webhook lag without letting a missed webhook keep
 * a plan alive indefinitely. A null period end (manual/admin grants) entitles.
 */
export const SUBSCRIPTION_ACCESS_GRACE_MS = DAY_MS

export type EntitlementCheckable = {
    status: string
    currentPeriodEnd?: Date | null
}

/** Whether a subscription row currently entitles its owner. */
export function isEntitlingSubscription(sub: EntitlementCheckable, now: number = Date.now()): boolean {
    if (!isEntitlingStatus(sub.status)) return false
    if (sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() + SUBSCRIPTION_ACCESS_GRACE_MS < now) return false
    return true
}

export type SubscriptionLike = {
    status: string
    product: string
    tier: string
    currentPeriodEnd: Date | null
}
// referralPlusUntil grants complimentary Plus across all products until it lapses.
// Optional so existing callers compile; selects that omit it simply won't apply
// the referral bump (graceful degradation, never an over-grant).
export type UserSub = { subscriptions?: SubscriptionLike[] | null; referralPlusUntil?: Date | null }

const TIER_RANK: Record<string, number> = { free: 0, plus: 1, pro: 2 }

export function higherTier(a: "free" | PaidTier, b: "free" | PaidTier): "free" | PaidTier {
    return (TIER_RANK[a] ?? 0) >= (TIER_RANK[b] ?? 0) ? a : b
}

export function hasActiveReferralPlus(user?: { referralPlusUntil?: Date | null } | null): boolean {
    return Boolean(user?.referralPlusUntil && user.referralPlusUntil.getTime() > Date.now())
}

/**
 * The tier a user holds for one product. Alias, Drop, Form and API limits all
 * resolve through this one function, so they cannot disagree about a user.
 */
export function resolveTierForProduct(user: UserSub | null | undefined, product: Product): "free" | PaidTier {
    let best: "free" | PaidTier = "free"
    for (const sub of user?.subscriptions ?? []) {
        if (!isEntitlingSubscription(sub)) continue
        if (sub.tier !== "plus" && sub.tier !== "pro") continue
        // bundle and business both grant their tier across every product.
        if (sub.product !== "bundle" && sub.product !== "business" && sub.product !== product) continue
        best = higherTier(best, sub.tier)
    }
    // Referral Plus tops up to at least Plus, never downgrading a paid Pro.
    if (hasActiveReferralPlus(user)) best = higherTier(best, "plus")
    return best
}

/**
 * Prisma filter equivalent of {@link isEntitlingSubscription}. A function (not a
 * constant) so the period cut-off is evaluated per query, never at module load.
 * Combine with other OR clauses via `AND: [...]` — it owns an `OR`.
 */
export function entitlingSubscriptionWhere(now: number = Date.now()) {
    return {
        status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
        OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: new Date(now - SUBSCRIPTION_ACCESS_GRACE_MS) } }],
    } satisfies Prisma.SubscriptionWhereInput
}

/** Active (entitling) subscription rows owned by a team/organization. */
export function activeTeamSubscriptionWhere(organizationId: string, now: number = Date.now()) {
    return {
        organizationId,
        ...entitlingSubscriptionWhere(now),
    } satisfies Prisma.SubscriptionWhereInput
}
