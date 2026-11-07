import "server-only"

import type { User } from "@prisma/client"

import type { SubscriptionLike } from "@/lib/billing/limits"
import { ENTITLING_SUBSCRIPTION_STATUSES, entitlingSubscriptionWhere } from "@/lib/billing/subscription-entitlement"
import { DAY_MS } from "@/lib/constants"
import { prisma } from "@/lib/prisma"
import { recentDunningWhere } from "@/lib/services/billing/dunning"

/**
 * User row enriched with the active/trialing subscriptions needed by the
 * synchronous limit helpers in `lib/billing/limits`.
 */
export type UserWithSubscriptions = User & { subscriptions: SubscriptionLike[] }

export async function getUserById(id: string): Promise<UserWithSubscriptions | null> {
    const user = await prisma.user.findUnique({
        where: { id },
        include: {
            subscriptions: {
                where: {
                    organizationId: null,
                    status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                },
                select: {
                    status: true,
                    product: true,
                    tier: true,
                    currentPeriodEnd: true,
                },
            },
            memberships: {
                select: {
                    organization: {
                        select: {
                            subscriptions: {
                                where: { status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] } },
                                select: {
                                    status: true,
                                    product: true,
                                    tier: true,
                                    currentPeriodEnd: true,
                                },
                            },
                        },
                    },
                },
            },
        },
    })

    if (!user) return null
    const { memberships = [], subscriptions = [], ...record } = user
    return {
        ...record,
        subscriptions: [
            ...subscriptions,
            ...memberships.flatMap((membership) => membership.organization.subscriptions),
        ],
    }
}

/** The bare users row (every column, no relations), or null when the account is gone. */
export async function getUserRecord(id: string) {
    return await prisma.user.findUnique({ where: { id } })
}

/** Whether the account still exists (a session can outlive a deleted user for a moment). */
export async function userExists(id: string): Promise<boolean> {
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true } })
    return user !== null
}

/** The user's suspension/restriction flags (and ban reason), or null when the account is gone. */
export async function getUserBanFlags(id: string) {
    return await prisma.user.findUnique({
        where: { id },
        select: {
            banned: true,
            banReason: true,
            banAliasCreation: true,
            banFileUpload: true,
        },
    })
}

/**
 * Returns the user's email and Stripe customer ID (resolved from the canonical
 * Subscription table) for billing portal / checkout flows.
 */
export async function getUserBillingState(userId: string) {
    const [user, stripeSub] = await Promise.all([
        prisma.user.findUnique({
            where: { id: userId },
            select: { email: true },
        }),
        prisma.subscription.findFirst({
            where: {
                userId,
                organizationId: null,
                provider: "stripe",
                providerCustomerId: { not: null },
            },
            orderBy: [{ status: "asc" }, { createdAt: "desc" }],
            select: { providerCustomerId: true },
        }),
    ])

    if (!user) return null

    return {
        email: user.email,
        stripeCustomerId: stripeSub?.providerCustomerId ?? null,
    }
}

/**
 * Whether the user is a paying customer: they hold a live personal
 * subscription (including one in dunning, which is still billing at Stripe),
 * or belong to a team whose subscription is live. Complimentary referral Plus
 * does not count — those users have never paid.
 */
export async function isPayingCustomer(userId: string, now: number = Date.now()): Promise<boolean> {
    const subscription = await prisma.subscription.findFirst({
        where: {
            OR: [
                { userId, organizationId: null, ...entitlingSubscriptionWhere(now) },
                { userId, organizationId: null, ...recentDunningWhere(now) },
                { organization: { members: { some: { userId } } }, ...entitlingSubscriptionWhere(now) },
                { organization: { members: { some: { userId } } }, ...recentDunningWhere(now) },
            ],
        },
        select: { id: true },
    })
    return subscription !== null
}

export async function getUserIdByEmail(email: string) {
    return await prisma.user.findUnique({
        where: { email },
        select: { id: true },
    })
}

/** The account ban flags `evaluateBan` needs for an upload-scoped check, or null when the user is gone. */
export async function getUserUploadBanFlags(userId: string) {
    return prisma.user.findUnique({
        where: { id: userId },
        select: { banned: true, banFileUpload: true, banReason: true },
    })
}

/**
 * Profile, storage, and PERSONAL resource counts (org-owned rows excluded;
 * soft-deleted drops excluded) for the user-facing usage summary in /api/v1/me.
 */
export async function getUserWithPersonalCounts(userId: string) {
    return prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            email: true,
            name: true,
            storageUsed: true,
            // Admin-grantable storage floor; enforcement
            // (getUserAndLimits) uses max(plan, grant).
            storageLimit: true,
            createdAt: true,
            referralPlusUntil: true,
            _count: {
                select: {
                    aliases: { where: { organizationId: null } },
                    drops: { where: { organizationId: null, deletedAt: null } },
                    domains: { where: { organizationId: null } },
                    recipients: { where: { organizationId: null } },
                },
            },
        },
    })
}

/**
 * Look up a user by Stripe customer ID via the canonical Subscription table.
 */
export async function getUserIdByStripeCustomerId(stripeCustomerId: string) {
    const sub = await prisma.subscription.findFirst({
        where: { provider: "stripe", providerCustomerId: stripeCustomerId },
        select: { userId: true },
        orderBy: { createdAt: "desc" },
    })
    return sub?.userId ? { id: sub.userId } : null
}

/**
 * Returns users whose account age falls inside a given window, for
 * scheduled drip emails.
 *
 * The window is inclusive on the lower bound and exclusive on the upper,
 * so running this daily with `[N, N+1)` days covers everyone exactly once.
 *
 * Paid users (including complimentary referral Plus) and accounts with a
 * pending deletion request are always excluded. The optional `activityGate`
 * skips users who've already done the thing the email is asking them to do —
 * so engaged users stop getting nudges without needing a separate
 * unsubscribe flow.
 *
 * Ordered by (createdAt, id) and paged with `cursor` (the last id of the
 * previous page) so callers can walk past already-emailed users instead of
 * re-reading the same first page on busy days.
 */
export async function getDripCohort(opts: {
    minAgeMs: number
    maxAgeMs: number
    excludeEmails: string[]
    limit: number
    activityGate?: "aliases" | "drops" | "apiKeys"
    cursor?: string
}) {
    const { minAgeMs, maxAgeMs, excludeEmails, limit, activityGate, cursor } = opts
    const now = Date.now()
    const upperBound = new Date(now - minAgeMs) // newer boundary
    const lowerBound = new Date(now - maxAgeMs) // older boundary

    const activityFilter =
        activityGate === "aliases"
            ? { aliases: { none: {} } }
            : activityGate === "drops"
              ? { drops: { none: {} } }
              : activityGate === "apiKeys"
                ? { apiKeys: { none: {} } }
                : {}

    return await prisma.user.findMany({
        where: {
            createdAt: { gte: lowerBound, lt: upperBound },
            emailVerified: true,
            banned: false,
            subscriptions: {
                none: {
                    organizationId: null,
                    status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                },
            },
            memberships: {
                none: {
                    organization: {
                        subscriptions: { some: { status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] } } },
                    },
                },
            },
            dripUnsubscribed: false,
            deletionRequest: { is: null },
            OR: [{ referralPlusUntil: null }, { referralPlusUntil: { lte: new Date(now) } }],
            email: {
                notIn: excludeEmails,
                not: { endsWith: "@anon.li" },
            },
            ...activityFilter,
        },
        select: { id: true, email: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: limit,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
}

/**
 * Returns free-tier users who are engaged enough with the product to be
 * worth upselling — either many aliases or high forward volume.
 *
 * A user is considered "heavy" if they have:
 *   - ≥ `minAliases` aliases, OR
 *   - SUM(emailsReceived) ≥ `minEmailsForwarded` across their aliases.
 *
 * Excludes: paying users (including complimentary referral Plus), banned
 * users, internal/review accounts, unverified accounts, and accounts with a
 * pending deletion request.
 *
 * Ordered deterministically (id breaks ties) so callers can page with
 * `offset` past users still inside their cooldown.
 */
export async function getHeavyFreeUsers(opts: {
    minAliases: number
    minEmailsForwarded: number
    excludeEmails: string[]
    createdBefore: Date
    limit: number
    offset?: number
}) {
    const { minAliases, minEmailsForwarded, excludeEmails, createdBefore, limit, offset = 0 } = opts

    return await prisma.$queryRaw<
        Array<{
            id: string
            email: string
            aliasCount: number
            emailsForwarded: number
        }>
    >`
        SELECT u.id, u.email, COUNT(a.id)::int AS "aliasCount", COALESCE(SUM(a."emailsReceived"), 0)::int AS "emailsForwarded"
        FROM users u
        INNER JOIN aliases a ON a."userId" = u.id AND a."organizationId" IS NULL
        WHERE NOT EXISTS (
            SELECT 1 FROM subscriptions s
            WHERE s."userId" = u.id
              AND s."organizationId" IS NULL
              AND s.status IN ('active', 'trialing')
          )
          AND NOT EXISTS (
            SELECT 1
            FROM members m
            INNER JOIN subscriptions s ON s."organizationId" = m."organizationId"
            WHERE m."userId" = u.id
              AND s.status IN ('active', 'trialing')
          )
          AND NOT EXISTS (
            SELECT 1 FROM deletion_requests d WHERE d."userId" = u.id
          )
          AND (u."referral_plus_until" IS NULL OR u."referral_plus_until" <= NOW())
          AND u.banned = false
          AND u."emailVerified" = true
          AND u."drip_unsubscribed" = false
          AND u."createdAt" < ${createdBefore}
          AND u.email NOT LIKE '%@anon.li'
          AND u.email <> ALL(${excludeEmails}::text[])
        GROUP BY u.id, u.email
        HAVING COUNT(a.id) >= ${minAliases} OR COALESCE(SUM(a."emailsReceived"), 0) >= ${minEmailsForwarded}
        ORDER BY COALESCE(SUM(a."emailsReceived"), 0) DESC, COUNT(a.id) DESC, u.id ASC
        LIMIT ${limit}
        OFFSET ${offset}
    `
}

/**
 * Find crypto subscribers whose canonical subscription expires within `windowEnd`.
 * Used by the billing cron to send 14-day / 3-day renewal reminders.
 */
export async function getCryptoRenewalReminderUsers(now: Date, windowEnd: Date) {
    const subs = await prisma.subscription.findMany({
        where: {
            provider: "crypto",
            organizationId: null,
            status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
            currentPeriodEnd: { gt: now, lte: windowEnd },
        },
        select: {
            product: true,
            tier: true,
            currentPeriodEnd: true,
            user: { select: { id: true, email: true } },
        },
    })

    // Within the grace window (DAY_MS) treat the period end as still valid.
    const cutoff = now.getTime()
    return (
        subs
            // Skip subs whose buyer was deleted (userId SET NULL): no one to remind.
            .filter((s) => s.user && s.currentPeriodEnd && s.currentPeriodEnd.getTime() + DAY_MS > cutoff)
            .map((s) => ({
                id: s.user!.id,
                email: s.user!.email,
                product: s.product,
                tier: s.tier,
                currentPeriodEnd: s.currentPeriodEnd,
            }))
    )
}
