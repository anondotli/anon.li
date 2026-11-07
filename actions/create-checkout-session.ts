"use server"

import { redirect } from "next/navigation"

import { runSecureAction } from "@/lib/api/safe-action"
import {
    isValidFrequency,
    isValidProduct,
    isValidTier,
    type BillingFrequency,
    type Product,
    type Tier,
} from "@/lib/billing/stripe-prices"
import { ValidationError } from "@/lib/errors"
import { createPersonalCheckoutSession } from "@/lib/services/billing/checkout"

interface CheckoutParams {
    product: Product
    tier: Tier
    frequency: BillingFrequency
    /** Optional promotion code to pre-apply */
    promoCode?: string
}

/**
 * Start a Stripe checkout for a personal subscription and redirect to it.
 * Returns an error state when the plan is invalid or the user already has a
 * live subscription.
 */
export async function createCheckoutSession(params: CheckoutParams) {
    const result = await runSecureAction<void, string>({ rateLimitKey: "stripeOps" }, async (_data, userId) => {
        // Server actions accept arbitrary input regardless of their TypeScript signature.
        const { product, tier, frequency, promoCode } = params as Partial<Record<keyof CheckoutParams, unknown>>
        if (!isValidProduct(product) || !isValidTier(tier) || !isValidFrequency(frequency)) {
            throw new ValidationError("Invalid plan selection")
        }
        return createPersonalCheckoutSession({
            userId,
            product,
            tier,
            frequency,
            promoCode: typeof promoCode === "string" && promoCode.length <= 50 ? promoCode : undefined,
            flow: "personal",
        })
    })

    if (result.error) {
        return result
    }

    redirect(result.data!)
}
