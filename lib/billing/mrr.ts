import "server-only"

import { ALIAS_PLANS, BUNDLE_PLANS, BUSINESS_SEAT_PRICE, DROP_PLANS, FORM_PLANS } from "@/config/plans"
import { getPlanPriceIds, type Product, type Tier } from "@/lib/billing/stripe-prices"

const PLANS_BY_PRODUCT: Record<Product, Record<string, { price: { monthly: number; yearly: number } } | undefined>> = {
    bundle: BUNDLE_PLANS,
    alias: ALIAS_PLANS,
    drop: DROP_PLANS,
    form: FORM_PLANS,
}

/**
 * Monthly USD list price of one subscription row ("book MRR"). The billing
 * interval is inferred from `providerPriceId` (crypto rows store the matching
 * Stripe price id): yearly prices are normalized to monthly (÷ 12), and
 * unrecognized ids (legacy or manual grants) fall back to the monthly price.
 */
export function monthlyListPriceUsd(sub: {
    product: string
    tier: string
    seats: number
    providerPriceId: string | null
}): number {
    if (sub.product === "business") {
        const isYearly =
            sub.providerPriceId !== null && sub.providerPriceId === getPlanPriceIds("business", "pro")?.yearly
        return (isYearly ? BUSINESS_SEAT_PRICE.yearly / 12 : BUSINESS_SEAT_PRICE.monthly) * Math.max(sub.seats, 1)
    }
    const plan = PLANS_BY_PRODUCT[sub.product as Product]?.[sub.tier]
    if (!plan) return 0
    const yearlyId = getPlanPriceIds(sub.product as Product, sub.tier as Tier)?.yearly
    return yearlyId && sub.providerPriceId === yearlyId ? plan.price.yearly / 12 : plan.price.monthly
}
