import "server-only"
import { activeTeamSubscriptionWhere } from "@/lib/billing/subscription-entitlement"
import { prisma } from "@/lib/prisma"
import { recentDunningWhere } from "@/lib/services/billing/dunning"

/**
 * Emails of an organization's owners + admins — the people who should receive
 * org-level operational notifications (e.g. a shared domain failing re-verification,
 * a seat/billing change). Roles are single-valued per member (owner | admin | member),
 * matching how the rest of the app treats `Member.role`.
 *
 * De-duped; empty if the org has no resolvable admin emails.
 */
export async function getOrgAdminEmails(organizationId: string): Promise<string[]> {
    const members = await prisma.member.findMany({
        where: { organizationId, role: { in: ["owner", "admin"] } },
        select: { user: { select: { email: true } } },
    })
    const emails = members.map((m) => m.user?.email).filter((email): email is string => Boolean(email))
    return Array.from(new Set(emails))
}

/** The organization's display name, or null when it no longer exists. */
export async function getOrganizationName(organizationId: string): Promise<string | null> {
    const organization = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: { name: true },
    })
    return organization?.name ?? null
}

/**
 * The Team page's plan facts (the entitling subscription with the most seats)
 * and the org's key-rotation / 2FA settings, fetched in parallel. `pastDue` is
 * a subscription whose failed payment Stripe is still retrying: it grants
 * nothing, but the owner has to fix it in the billing portal.
 */
export async function getTeamOverview(organizationId: string) {
    const [subscription, pastDue, organization] = await Promise.all([
        prisma.subscription.findFirst({
            where: activeTeamSubscriptionWhere(organizationId),
            orderBy: { seats: "desc" },
            select: { seats: true, status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true },
        }),
        prisma.subscription.findFirst({
            where: { organizationId, ...recentDunningWhere() },
            orderBy: { updatedAt: "desc" },
            select: { seats: true, currentPeriodEnd: true },
        }),
        prisma.organization.findUnique({
            where: { id: organizationId },
            select: { keyRotationRecommendedAt: true, enforce2FA: true, orgKeyGeneration: true },
        }),
    ])
    return { subscription, pastDue, organization }
}

/** Number of members currently in the organization. */
export async function countOrgMembers(organizationId: string): Promise<number> {
    return prisma.member.count({ where: { organizationId } })
}

/** Number of the organization's pending invitations that have not expired yet (each reserves a seat). */
export async function countPendingOrgInvitations(organizationId: string): Promise<number> {
    return prisma.invitation.count({
        where: { organizationId, status: "pending", expiresAt: { gt: new Date() } },
    })
}
