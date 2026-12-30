import "server-only"

import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { prisma } from "@/lib/prisma"
import { recentDunningWhere } from "@/lib/services/billing/dunning"

/**
 * The user's newest entitling PERSONAL Stripe subscription (organizationId
 * null). A team's Business subscription also carries its buyer's user id, so
 * personal plan changes must target exactly this row.
 */
export async function getPersonalStripeSubscription(userId: string) {
    return prisma.subscription.findFirst({
        where: {
            userId,
            provider: "stripe",
            organizationId: null,
            status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
            providerSubscriptionId: { not: null },
        },
        select: { providerSubscriptionId: true },
        orderBy: { createdAt: "desc" },
    })
}

/**
 * The org's newest entitling Stripe subscription (the canonical local row).
 * Seat changes act on exactly this subscription — never the owner's personal
 * one — so personal billing and team billing can't cross-contaminate.
 */
export async function getActiveOrgStripeSubscription(organizationId: string) {
    return prisma.subscription.findFirst({
        where: {
            organizationId,
            provider: "stripe",
            status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
            providerSubscriptionId: { not: null },
        },
        orderBy: { createdAt: "desc" },
        select: { providerSubscriptionId: true, providerCustomerId: true },
    })
}

/**
 * The org's subscription the owner can open in the billing portal: an
 * entitling one, or one whose failed payment Stripe is still retrying. The
 * portal is where that payment gets fixed, and checkout refuses a new team
 * plan until it is.
 */
export async function getManageableOrgStripeSubscription(organizationId: string) {
    return prisma.subscription.findFirst({
        where: {
            organizationId,
            provider: "stripe",
            providerCustomerId: { not: null },
            OR: [{ status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] } }, recentDunningWhere()],
        },
        orderBy: { createdAt: "desc" },
        select: { providerCustomerId: true },
    })
}
