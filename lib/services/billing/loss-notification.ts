import "server-only"

import { prisma } from "@/lib/prisma"

/**
 * Atomically claim the right to announce the loss of a subscription. Returns
 * true for the first loss signal only; repeated signals (dunning retries, an
 * `unpaid` update followed by deletion) return false until the subscription is
 * entitling again (upsertStripeSubscription clears the marker).
 */
export async function claimSubscriptionLossNotification(providerSubscriptionId: string): Promise<boolean> {
    const result = await prisma.subscription.updateMany({
        where: { providerSubscriptionId, lossNotifiedAt: null },
        data: { lossNotifiedAt: new Date() },
    })
    return result.count > 0
}
