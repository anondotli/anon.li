import { ServiceUnavailableError } from "@/lib/api-error-utils"
import { apiSuccess } from "@/lib/api-response"
import { withPolicy } from "@/lib/route-policy"
import { syncSubscriptionFromStripe } from "@/lib/services/subscription-sync"

export const dynamic = "force-dynamic"

/**
 * POST /api/billing/sync
 *
 * On-demand subscription sync from Stripe, for when:
 * - a user reports their subscription state looks stale,
 * - the canonical Subscription row has a past period end but the user believes
 *   they're subscribed, or
 * - a failed webhook was resolved manually in Stripe.
 *
 * Rate-limited per user: every call hits the Stripe API.
 */
export const POST = withPolicy(
    { auth: "session", requireCsrf: true, rateLimit: "stripeOps" },
    async (ctx) => {
        const result = await syncSubscriptionFromStripe(ctx.userId!)
        if (!result.synced) {
            // The service logs the provider error; don't echo it to the caller.
            throw new ServiceUnavailableError("Couldn't sync your subscription right now. Please try again later.")
        }
        return apiSuccess({ synced: true }, ctx.requestId)
    },
)
