"use server"

import { redirect } from "next/navigation"
import type Stripe from "stripe"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { runSecureAction } from "@/lib/api/safe-action"
import { stripe } from "@/lib/billing/stripe"
import {
    getStripePriceId,
    isValidProduct,
    isValidTier,
    isValidFrequency,
    type Product,
    type Tier,
    type BillingFrequency,
} from "@/lib/billing/stripe-prices"
import { entitlingSubscriptionWhere } from "@/lib/billing/subscription-entitlement"
import { ConflictError, ServiceUnavailableError, ValidationError } from "@/lib/errors"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { publicEnv } from "@/lib/public-env"
import { recentDunningWhere } from "@/lib/services/billing/dunning"

const logger = createLogger("StripeCheckout")

interface CheckoutParams {
    product: Product
    tier: Tier
    frequency: BillingFrequency
    /** Optional promotion/coupon code to pre-apply */
    promoCode?: string
}

/**
 * Validate and parse checkout parameters from untrusted input.
 * Returns null if validation fails.
 */
function parseCheckoutParams(params: unknown): {
    product: Product
    tier: Tier
    frequency: BillingFrequency
    promoCode?: string
} | null {
    if (typeof params !== "object" || params === null) {
        return null
    }

    const obj = params as Record<string, unknown>

    if (!isValidProduct(obj.product) || !isValidTier(obj.tier) || !isValidFrequency(obj.frequency)) {
        return null
    }

    let promoCode: string | undefined
    if (obj.promoCode !== undefined) {
        if (typeof obj.promoCode !== "string" || obj.promoCode.length > 50) {
            logger.warn("Invalid promo code format, ignoring")
        } else if (obj.promoCode.length > 0) {
            // Sanitize: only allow alphanumeric, dashes, and underscores
            promoCode = obj.promoCode.replace(/[^a-zA-Z0-9_-]/g, "").toUpperCase()
        }
    }

    return {
        product: obj.product,
        tier: obj.tier,
        frequency: obj.frequency,
        promoCode,
    }
}

/**
 * Create a Stripe checkout session for a subscription.
 */
export async function createCheckoutSession(params: CheckoutParams) {
    const result = await runSecureAction<void, string>(
        { rateLimitKey: "stripeOps" },
        async (_data, userId, { session }) => {
            const email = session.user.email
            if (!email) {
                throw new ValidationError("Your account needs an email address before you can subscribe.")
            }

            let priceId: string | null = null
            let promoCode: string | undefined

            const validatedParams = parseCheckoutParams(params)
            if (validatedParams) {
                priceId = getStripePriceId(validatedParams.product, validatedParams.tier, validatedParams.frequency)
                promoCode = validatedParams.promoCode
            }

            if (!priceId) {
                throw new ValidationError("Invalid plan selection")
            }

            // A subscription in dunning (past_due/unpaid) is still live at
            // Stripe; a second checkout would bill the user twice once the
            // failed payment is recovered.
            const existingSub = await prisma.subscription.findFirst({
                where: {
                    userId,
                    organizationId: null,
                    OR: [entitlingSubscriptionWhere(), recentDunningWhere()],
                },
                select: { status: true },
            })

            if (existingSub?.status === "past_due") {
                throw new ConflictError(
                    "Your subscription has a failed payment. Update your payment method from the billing portal instead of starting a new subscription.",
                )
            }
            if (existingSub) {
                throw new ConflictError("You already have an active subscription. Manage it from your billing page.")
            }

            // Base checkout session config
            const baseConfig = {
                mode: "subscription" as const,
                allowed_payment_method_types: ["card" as const],
                customer_email: email,
                client_reference_id: userId,
                line_items: [
                    {
                        price: priceId,
                        quantity: 1,
                    },
                ],
                success_url: `${publicEnv.NEXT_PUBLIC_APP_URL}/dashboard/billing?success=true`,
                cancel_url: `${publicEnv.NEXT_PUBLIC_APP_URL}/dashboard/billing?canceled=true`,
                // Webhook payloads never include line_items; the expired-checkout
                // recovery flow reads the abandoned plan from here.
                metadata: {
                    userId,
                    priceId,
                    ...(validatedParams && {
                        product: validatedParams.product,
                        tier: validatedParams.tier,
                        frequency: validatedParams.frequency,
                    }),
                },
            }

            // Build the final config with promotion code handling
            let checkoutConfig: Stripe.Checkout.SessionCreateParams

            // If a specific promo code was provided, try to look it up and pre-apply it
            if (promoCode) {
                try {
                    // Look up the promotion code in Stripe
                    const promotionCodes = await stripe.promotionCodes.list({
                        code: promoCode,
                        active: true,
                        limit: 1,
                    })

                    const matchedPromo = promotionCodes.data[0]
                    if (matchedPromo) {
                        // Pre-apply the promotion code (uses discounts instead of allow_promotion_codes)
                        checkoutConfig = {
                            ...baseConfig,
                            discounts: [{ promotion_code: matchedPromo.id }],
                        }
                    } else {
                        logger.warn("Promo code not found or inactive", { promoCode })
                        // Fall back to allowing manual entry
                        checkoutConfig = {
                            ...baseConfig,
                            allow_promotion_codes: true,
                        }
                    }
                } catch (promoError) {
                    logger.error("Error looking up promo code", promoError)
                    // Continue without the promo code - user can still enter it manually
                    checkoutConfig = {
                        ...baseConfig,
                        allow_promotion_codes: true,
                    }
                }
            } else {
                // No promo code provided - allow customers to enter one manually
                checkoutConfig = {
                    ...baseConfig,
                    allow_promotion_codes: true,
                }
            }

            const checkoutSession = await stripe.checkout.sessions.create(checkoutConfig)

            if (!checkoutSession.url) {
                throw new ServiceUnavailableError("Checkout is temporarily unavailable. Please try again.")
            }

            // Authoritative checkout funnel event (server-side — the client-side
            // checkout_started was removed so the funnel isn't double-counted).
            if (validatedParams) {
                trackServerEvent(userId, "checkout_started", {
                    provider: "stripe",
                    product: validatedParams.product,
                    tier: validatedParams.tier,
                    frequency: validatedParams.frequency,
                    price_id: priceId,
                    has_promo_code: Boolean(validatedParams.promoCode),
                    flow: "personal",
                })
            }

            return checkoutSession.url
        },
    )

    if (result.error) {
        return result
    }

    redirect(result.data!)
}
