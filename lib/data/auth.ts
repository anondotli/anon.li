import "server-only"

import type { Prisma } from "@prisma/client"
import { cache } from "react"

import type { SubscriptionLike } from "@/lib/billing/limits"
import {
    activeTeamSubscriptionWhere,
    ENTITLING_SUBSCRIPTION_STATUSES,
    entitlingSubscriptionWhere,
} from "@/lib/billing/subscription-entitlement"
import { prisma } from "@/lib/prisma"

interface AuthUserState {
    id: string
    isAdmin: boolean
    banned: boolean
    twoFactorEnabled: boolean
    subscriptions: SubscriptionLike[]
    referralPlusUntil: Date | null
    memberships: { organizationId: string; role: string; enforce2FA: boolean }[]
}

interface AuthApiKeyRecord {
    id: string
    user: Pick<AuthUserState, "id" | "banned" | "subscriptions" | "referralPlusUntil" | "twoFactorEnabled">
    // Org-owned keys (organizationId set) meter quota against the org and resolve
    // tier from the org's subscriptions (Track G). null = personal key.
    organizationId: string | null
    organizationSubscriptions: SubscriptionLike[] | null
    /** The owning org's 2FA policy (false for personal keys). */
    organizationEnforce2FA: boolean
}

const ACTIVE_SUBSCRIPTION_FIELDS = {
    status: true,
    product: true,
    tier: true,
    currentPeriodEnd: true,
} satisfies Prisma.SubscriptionSelect

const ACTIVE_PERSONAL_SUBSCRIPTION_SELECT = {
    where: {
        organizationId: null,
        status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
    },
    select: ACTIVE_SUBSCRIPTION_FIELDS,
} satisfies Prisma.User$subscriptionsArgs

/**
 * Entitling org (team) subscriptions — the shared definition from
 * lib/billing/subscription-entitlement (status AND period). A function so the period
 * cut-off is computed per query.
 */
function activeOrgSubscriptionSelect() {
    return {
        where: entitlingSubscriptionWhere(),
        select: ACTIVE_SUBSCRIPTION_FIELDS,
    } satisfies Prisma.Organization$subscriptionsArgs
}

/**
 * Active subscriptions owned by an organization. Used to derive ORG-scope
 * resource limits from the org's own plan (e.g. Business), independent of any
 * single member's personal plan. Returns a UserSub-shaped context (no personal
 * referral perk) so getPlanLimits/getDropLimits/etc. yield the org's allowances.
 */
export async function getOrgLimitContext(organizationId: string): Promise<{
    subscriptions: SubscriptionLike[]
    referralPlusUntil: null
    storageUsed: bigint
}> {
    const organization = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: {
            storageUsed: true,
            subscriptions: activeOrgSubscriptionSelect(),
        },
    })
    return {
        subscriptions: organization?.subscriptions ?? [],
        referralPlusUntil: null,
        storageUsed: organization?.storageUsed ?? BigInt(0),
    }
}

/**
 * Whether an org has an active Business subscription. Purchase-first Teams: an
 * unsubscribed org is a zero-capacity workspace, so the dashboard create pages
 * use this to show a "subscribe to unlock" state. Keyed on the SAME active-sub
 * query as getOrgLimitContext, so the UI gate and the server enforcement
 * (assertOrgPlanActive) agree exactly.
 */
export async function isOrgSubscribed(organizationId: string): Promise<boolean> {
    const sub = await prisma.subscription.findFirst({
        where: activeTeamSubscriptionWhere(organizationId),
        select: { id: true },
    })
    return Boolean(sub)
}

export interface OrganizationAccessState {
    exists: boolean
    suspended: boolean
    subscribed: boolean
}

/**
 * Resolve the server-enforced access state for an organization in one query.
 *
 * Route policies use this at the authenticated trust boundary instead of
 * relying on dashboard-only subscription checks. A missing organization is
 * represented explicitly so stale session/API-key org context fails closed.
 */
export async function getOrganizationAccessState(organizationId: string): Promise<OrganizationAccessState> {
    const organization = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: {
            suspendedAt: true,
            subscriptions: {
                where: entitlingSubscriptionWhere(),
                take: 1,
                select: { id: true },
            },
        },
    })

    return {
        exists: Boolean(organization),
        suspended: Boolean(organization?.suspendedAt),
        subscribed: Boolean(organization?.subscriptions.length),
    }
}

/**
 * Staff-suspension state for an organization. When `suspended` is true the org
 * is frozen: runScopedAction rejects org-scoped writes and the dashboard shows a
 * banner. Set only by the admin panel (AdminService.suspendOrganization).
 */
export async function getOrganizationSuspension(
    organizationId: string,
): Promise<{ suspended: boolean; reason: string | null }> {
    const org = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: { suspendedAt: true, suspendedReason: true },
    })
    return { suspended: Boolean(org?.suspendedAt), reason: org?.suspendedReason ?? null }
}

/**
 * Auth-relevant user state (admin/ban flags, 2FA, subscriptions incl. inherited
 * team plans). Memoized per request with React `cache`: the session, the
 * action/route wrapper, and the handler all need it, and it costs up to two
 * queries. Outside a React request scope (cron, scripts, tests) it runs uncached.
 */
export const getAuthUserState = cache(loadAuthUserState)

async function loadAuthUserState(userId: string): Promise<AuthUserState | null> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            isAdmin: true,
            banned: true,
            twoFactorEnabled: true,
            referralPlusUntil: true,
            subscriptions: ACTIVE_PERSONAL_SUBSCRIPTION_SELECT,
            memberships: {
                select: {
                    organizationId: true,
                    role: true,
                    // Org-wide 2FA enforcement policy, surfaced on the session so
                    // org-scoped gates can require 2FA (lib/auth/access-policy.ts).
                    organization: { select: { enforce2FA: true } },
                },
            },
            deletionRequest: {
                select: { id: true },
            },
        },
    })

    if (!user || user.deletionRequest) {
        return null
    }

    const { deletionRequest: _deletionRequest, memberships, ...rest } = user
    const authUser: AuthUserState = {
        ...rest,
        // Flatten the org's enforce2FA onto each membership.
        memberships: memberships.map((m) => ({
            organizationId: m.organizationId,
            role: m.role,
            enforce2FA: m.organization?.enforce2FA ?? false,
        })),
    }

    // Seat-based entitlements: a member inherits the active subscriptions of the
    // orgs they belong to (e.g. a team's Business plan). One extra query, and
    // only when the user is actually in an org.
    const orgIds = authUser.memberships.map((m) => m.organizationId)
    if (orgIds.length > 0) {
        const orgSubscriptions = await prisma.subscription.findMany({
            where: {
                organizationId: { in: orgIds },
                ...entitlingSubscriptionWhere(),
            },
            select: ACTIVE_SUBSCRIPTION_FIELDS,
        })
        authUser.subscriptions = [...authUser.subscriptions, ...orgSubscriptions]
    }

    return authUser
}

export async function getAuthApiKeyRecord(
    keyHash: string,
): Promise<(AuthApiKeyRecord & { expiresAt: Date | null }) | null> {
    const apiKey = await prisma.apiKey.findUnique({
        where: { keyHash },
        select: {
            id: true,
            expiresAt: true,
            organizationId: true,
            organization: { select: { enforce2FA: true, subscriptions: activeOrgSubscriptionSelect() } },
            user: {
                select: {
                    id: true,
                    banned: true,
                    twoFactorEnabled: true,
                    referralPlusUntil: true,
                    subscriptions: ACTIVE_PERSONAL_SUBSCRIPTION_SELECT,
                    memberships: {
                        select: {
                            organization: {
                                select: { subscriptions: activeOrgSubscriptionSelect() },
                            },
                        },
                    },
                    deletionRequest: {
                        select: { id: true },
                    },
                },
            },
        },
    })

    if (!apiKey || apiKey.user.deletionRequest) {
        return null
    }

    const { deletionRequest: _deletionRequest, memberships = [], subscriptions, ...user } = apiKey.user
    return {
        id: apiKey.id,
        expiresAt: apiKey.expiresAt,
        organizationId: apiKey.organizationId,
        organizationSubscriptions: apiKey.organization?.subscriptions ?? null,
        organizationEnforce2FA: Boolean(apiKey.organization?.enforce2FA),
        user: {
            ...user,
            subscriptions: [
                ...subscriptions,
                ...memberships.flatMap((membership) => membership.organization.subscriptions),
            ],
        },
    }
}

/** The user's unexpired login sessions (id, user agent, created at), newest first. */
export async function getActiveSessions(userId: string) {
    return await prisma.session.findMany({
        where: {
            userId,
            expiresAt: { gt: new Date() },
        },
        select: {
            id: true,
            userAgent: true,
            createdAt: true,
        },
        orderBy: { createdAt: "desc" },
    })
}

export async function touchApiKeyLastUsed(apiKeyId: string): Promise<void> {
    await prisma.apiKey.update({
        where: { id: apiKeyId },
        data: { lastUsedAt: new Date() },
    })
}
