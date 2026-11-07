import "server-only"

import type Stripe from "stripe"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { stripe } from "@/lib/billing/stripe"
import { getStripePriceId, type BillingFrequency, type Product, type Tier } from "@/lib/billing/stripe-prices"
import { activeTeamSubscriptionWhere, entitlingSubscriptionWhere } from "@/lib/billing/subscription-entitlement"
import { getUserBillingState } from "@/lib/data/user"
import { ConflictError, ServiceUnavailableError, ValidationError } from "@/lib/errors"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { publicEnv } from "@/lib/public-env"
import { recentDunningWhere } from "@/lib/services/billing/dunning"

const logger = createLogger("Checkout")

/**
 * Refuse a personal checkout while the user already has a live subscription.
 *
 * A subscription in dunning (past_due) is still live at Stripe: a second
 * checkout would bill the user twice once the failed payment recovers. A
 * running crypto subscription can be renewed with another crypto purchase
 * (crypto never auto-renews), so crypto checkout passes `exceptProvider`.
 */
export async function assertNoLivePersonalSubscription(
    userId: string,
    options: { exceptProvider?: "crypto" } = {},
): Promise<void> {
    const existing = await prisma.subscription.findFirst({
        where: {
            userId,
            organizationId: null,
            ...(options.exceptProvider && { provider: { not: options.exceptProvider } }),
            OR: [entitlingSubscriptionWhere(), recentDunningWhere()],
        },
        select: { status: true },
    })
    if (existing?.status === "past_due") {
        throw new ConflictError(
            "Your subscription has a failed payment. Update your payment method from the billing portal instead of starting a new subscription.",
        )
    }
    if (existing) {
        throw new ConflictError("You already have an active subscription. Manage it from your billing page.")
    }
}

/** Team equivalent of {@link assertNoLivePersonalSubscription}: one live subscription per organization. */
export async function assertNoLiveTeamSubscription(organizationId: string): Promise<void> {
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
}

/** Promotion codes are uppercase alphanumerics with dashes/underscores; anything else is stripped. */
function sanitizePromoCode(code: string | undefined): string | undefined {
    const sanitized = code?.replace(/[^a-zA-Z0-9_-]/g, "").toUpperCase()
    return sanitized || undefined
}

/**
 * Pre-apply a promotion code when it matches an active Stripe code; otherwise
 * (no code, unknown code, or lookup failure) let the customer enter one.
 */
async function promotionConfig(
    promoCode: string | undefined,
): Promise<Pick<Stripe.Checkout.SessionCreateParams, "discounts" | "allow_promotion_codes">> {
    if (!promoCode) return { allow_promotion_codes: true }
    try {
        const { data } = await stripe.promotionCodes.list({ code: promoCode, active: true, limit: 1 })
        const match = data[0]
        if (match) return { discounts: [{ promotion_code: match.id }] }
        logger.warn("Promo code not found or inactive", { promoCode })
    } catch (error) {
        logger.error("Error looking up promo code", error)
    }
    return { allow_promotion_codes: true }
}

interface PersonalCheckoutParams {
    userId: string
    product: Product
    tier: Tier
    frequency: BillingFrequency
    promoCode?: string
    /** Funnel attribution: the dashboard action or the REST API. */
    flow: "personal" | "api"
}

/**
 * Create a Stripe Checkout Session for a personal subscription and return its
 * URL. Reuses the user's existing Stripe customer when there is one, so a
 * returning subscriber doesn't get a second customer record.
 */
export async function createPersonalCheckoutSession(params: PersonalCheckoutParams): Promise<string> {
    const { userId, product, tier, frequency, flow } = params
    const priceId = getStripePriceId(product, tier, frequency)
    if (!priceId) throw new ValidationError("Invalid plan selection")

    await assertNoLivePersonalSubscription(userId)

    const user = await getUserBillingState(userId)
    if (!user?.email) throw new ValidationError("Your account needs an email address before you can subscribe.")

    const promoCode = sanitizePromoCode(params.promoCode)
    const appUrl = publicEnv.NEXT_PUBLIC_APP_URL
    const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        allowed_payment_method_types: ["card"],
        ...(user.stripeCustomerId ? { customer: user.stripeCustomerId } : { customer_email: user.email }),
        client_reference_id: userId,
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: `${appUrl}/dashboard/billing?success=true`,
        cancel_url: `${appUrl}/dashboard/billing?canceled=true`,
        // Webhook payloads never include line_items; the expired-checkout
        // recovery flow reads the abandoned plan from here.
        metadata: { userId, priceId, product, tier, frequency },
        ...(await promotionConfig(promoCode)),
    })
    if (!session.url) throw new ServiceUnavailableError("Checkout is temporarily unavailable. Please try again.")

    // The authoritative checkout funnel event (server-side, never double-counted).
    trackServerEvent(userId, "checkout_started", {
        provider: "stripe",
        product,
        tier,
        frequency,
        price_id: priceId,
        has_promo_code: Boolean(promoCode),
        flow,
    })

    return session.url
}
