/**
 * POST /api/v1/checkout - Create a Stripe checkout session
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { z } from "zod"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { apiError, apiSuccess, ErrorCodes, withNoStore, zodErrorToDetails } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { isOrgScope } from "@/lib/auth/ownership"
import { stripe } from "@/lib/billing/stripe"
import { getStripePriceId } from "@/lib/billing/stripe-prices"
import { entitlingSubscriptionWhere } from "@/lib/billing/subscription-entitlement"
import { getUserBillingState } from "@/lib/data/user"
import { prisma } from "@/lib/prisma"
import { publicEnv } from "@/lib/public-env"
import { recentDunningWhere } from "@/lib/services/billing/dunning"

export const dynamic = "force-dynamic"

const checkoutSchema = z.object({
    product: z.enum(["bundle", "alias", "drop"]),
    tier: z.enum(["plus", "pro"]),
    frequency: z.enum(["monthly", "yearly"]),
    promoCode: z.string().max(50).optional(),
})

export const POST = withPolicy(
    {
        auth: "api_key",
        requireCsrf: true,
        rateLimit: "stripeOps",
    },
    async (ctx) => {
        if (!ctx.userId) {
            return apiError("Unauthorized - API key required", ErrorCodes.UNAUTHORIZED, ctx.requestId, 401)
        }
        if (isOrgScope(scopeFromContext(ctx))) {
            return apiError("A personal API key is required", ErrorCodes.FORBIDDEN, ctx.requestId, 403)
        }

        const body = await ctx.request.json().catch(() => null)
        const validation = checkoutSchema.safeParse(body)
        if (!validation.success) {
            return apiError(
                "Validation failed",
                ErrorCodes.VALIDATION_ERROR,
                ctx.requestId,
                400,
                zodErrorToDetails(validation.error),
            )
        }

        const { product, tier, frequency, promoCode } = validation.data
        const priceId = getStripePriceId(product, tier, frequency)
        if (!priceId) {
            return apiError("Invalid price configuration", ErrorCodes.INVALID_REQUEST, ctx.requestId, 400)
        }

        // A subscription in dunning (past_due/unpaid) is still live at Stripe;
        // a second checkout would bill the user twice once it recovers.
        const existingSubscription = await prisma.subscription.findFirst({
            where: {
                userId: ctx.userId,
                organizationId: null,
                OR: [entitlingSubscriptionWhere(), recentDunningWhere()],
            },
            select: { id: true, status: true },
        })
        if (existingSubscription?.status === "past_due") {
            return apiError(
                "Your subscription has a failed payment. Update your payment method from the billing portal instead of starting a new subscription.",
                ErrorCodes.CONFLICT,
                ctx.requestId,
                409,
            )
        }
        if (existingSubscription) {
            return apiError(
                "You already have an active subscription. Manage it from your billing page.",
                ErrorCodes.CONFLICT,
                ctx.requestId,
                409,
            )
        }

        const user = await getUserBillingState(ctx.userId)
        if (!user?.email) {
            return apiError("User email not found", ErrorCodes.INTERNAL_ERROR, ctx.requestId, 500)
        }

        const sanitizedPromo = promoCode ? promoCode.replace(/[^a-zA-Z0-9_-]/g, "").toUpperCase() : undefined

        const baseConfig = {
            mode: "subscription" as const,
            allowed_payment_method_types: ["card" as const],
            ...(user.stripeCustomerId ? { customer: user.stripeCustomerId } : { customer_email: user.email }),
            client_reference_id: ctx.userId,
            line_items: [{ price: priceId, quantity: 1 }],
            success_url: `${publicEnv.NEXT_PUBLIC_APP_URL}/dashboard/billing?success=true`,
            cancel_url: `${publicEnv.NEXT_PUBLIC_APP_URL}/dashboard/billing?canceled=true`,
            // Webhook payloads never include line_items; the expired-checkout
            // recovery flow reads the abandoned plan from here.
            metadata: { userId: ctx.userId, priceId, product, tier, frequency },
        }

        let checkoutConfig: typeof baseConfig & {
            discounts?: { promotion_code: string }[]
            allow_promotion_codes?: boolean
        }

        if (sanitizedPromo) {
            try {
                const promotionCodes = await stripe.promotionCodes.list({
                    code: sanitizedPromo,
                    active: true,
                    limit: 1,
                })

                const matchedPromo = promotionCodes.data[0]
                checkoutConfig = matchedPromo
                    ? {
                          ...baseConfig,
                          discounts: [{ promotion_code: matchedPromo.id }],
                      }
                    : {
                          ...baseConfig,
                          allow_promotion_codes: true,
                      }
            } catch {
                checkoutConfig = { ...baseConfig, allow_promotion_codes: true }
            }
        } else {
            checkoutConfig = { ...baseConfig, allow_promotion_codes: true }
        }

        const checkoutSession = await stripe.checkout.sessions.create(checkoutConfig)
        if (!checkoutSession.url) {
            return apiError("Failed to create checkout session", ErrorCodes.INTERNAL_ERROR, ctx.requestId, 500)
        }

        // Authoritative checkout funnel event (server-side).
        trackServerEvent(ctx.userId, "checkout_started", {
            provider: "stripe",
            product,
            tier,
            frequency,
            price_id: priceId,
            has_promo_code: Boolean(sanitizedPromo),
            flow: "api",
        })

        return withNoStore(apiSuccess({ url: checkoutSession.url }, ctx.requestId))
    },
)
