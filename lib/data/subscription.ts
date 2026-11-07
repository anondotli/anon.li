import "server-only"

import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { prisma } from "@/lib/prisma"

/**
 * The user's newest entitling PERSONAL Stripe subscription (organizationId
 * null). The owner's org Business subscription shares the same Stripe
 * customer, so personal plan changes must target exactly this row.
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
 * The org's newest entitling Stripe subscription (the canonical local row). All
 * org billing management acts on exactly this subscription — never the owner's
 * personal one — so personal billing and team billing can't cross-contaminate.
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
