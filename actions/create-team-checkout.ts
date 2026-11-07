"use server"

import { redirect } from "next/navigation"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { runScopedAction } from "@/lib/api/safe-action"
import { isOrgScope } from "@/lib/auth/ownership"
import { stripe } from "@/lib/billing/stripe"
import { getBusinessPriceId } from "@/lib/billing/stripe-prices"
import { activeTeamSubscriptionWhere } from "@/lib/billing/subscription-entitlement"
import { ConflictError, ServiceUnavailableError, ValidationError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import { publicEnv } from "@/lib/public-env"
import { recentDunningWhere } from "@/lib/services/billing/dunning"

interface TeamCheckoutParams {
    frequency: "monthly" | "yearly"
    /** Requested seat count; clamped to at least the current member count. */
    seats?: number
}

/**
 * Start a per-seat Business (Teams) checkout for the active organization.
 * Owner-only. The subscription carries { userId, organizationId } in its
 * metadata so the webhook (upsertStripeSubscription) attaches it to the org and
 * records the seat quantity, and org entitlement inheritance grants every member
 * the plan.
 */
export async function createTeamCheckoutSession(params: TeamCheckoutParams) {
    const result = await runScopedAction<void, string>(
        { rateLimitKey: "stripeOps", minRole: "owner" },
        async (_data, scope, { session }) => {
            const email = session.user.email
            if (!email) {
                throw new ValidationError("Your account needs an email address before you can subscribe.")
            }
            // minRole: "owner" guarantees an active org context; narrow to a string id.
            if (!isOrgScope(scope)) throw new Error("Organization context required")
            const { organizationId } = scope

            const frequency = params.frequency === "yearly" ? "yearly" : "monthly"
            const priceId = getBusinessPriceId(frequency)
            if (!priceId) {
                throw new ServiceUnavailableError(
                    "Team plans are not available right now.",
                    "BUSINESS_PRICE_NOT_CONFIGURED",
                )
            }

            // One live subscription per org. One in dunning (past_due/unpaid)
            // is still live at Stripe; a second checkout would double-bill.
            const existing = await prisma.subscription.findFirst({
                where: {
                    OR: [activeTeamSubscriptionWhere(organizationId), { organizationId, ...recentDunningWhere() }],
                },
                select: { status: true },
            })
            if (existing?.status === "past_due") {
                throw new ConflictError(
                    "Your team's subscription has a failed payment. Update the payment method from the billing portal instead of starting a new subscription.",
                )
            }
            if (existing) {
                throw new ConflictError("Your team already has an active subscription. Manage it from billing.")
            }

            // Owner chooses how many seats to buy (default 2); never below the
            // current member count so existing members can't be left unpaid.
            const memberCount = await prisma.member.count({ where: { organizationId } })
            const requested = Math.min(Math.max(Math.trunc(params.seats ?? 2), 1), 10000)
            const seats = Math.max(requested, memberCount)

            const checkoutSession = await stripe.checkout.sessions.create({
                mode: "subscription",
                allowed_payment_method_types: ["card"],
                customer_email: email,
                client_reference_id: scope.userId,
                line_items: [{ price: priceId, quantity: seats }],
                allow_promotion_codes: true,
                subscription_data: {
                    metadata: { userId: scope.userId, organizationId },
                },
                metadata: {
                    userId: scope.userId,
                    organizationId,
                    // Read by the expired-checkout recovery flow (webhook
                    // payloads never include line_items).
                    priceId,
                    product: "business",
                    tier: "pro",
                    frequency,
                },
                success_url: `${publicEnv.NEXT_PUBLIC_APP_URL}/dashboard/team?success=true`,
                cancel_url: `${publicEnv.NEXT_PUBLIC_APP_URL}/dashboard/team?canceled=true`,
            })

            if (!checkoutSession.url) {
                throw new ServiceUnavailableError("Checkout is temporarily unavailable. Please try again.")
            }

            // Authoritative checkout funnel event (server-side).
            trackServerEvent(scope.userId, "checkout_started", {
                provider: "stripe",
                product: "business",
                tier: "pro",
                frequency,
                price_id: priceId,
                seats,
                flow: "team",
            })

            return checkoutSession.url
        },
    )

    if (result.error) {
        return result
    }

    redirect(result.data!)
}
