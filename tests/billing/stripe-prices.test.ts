import { describe, expect, it, vi } from "vitest"

import { getBusinessPriceId, getPlanFromPriceId, getPlanPriceIds, getStripePriceId } from "@/lib/billing/stripe-prices"

describe("Stripe price lookups", () => {
    it("reads price IDs from the environment at call time", () => {
        vi.stubEnv("STRIPE_DROP_PRO_YEARLY_PRICE_ID", "price_drop_pro_yearly_v2")

        expect(getPlanPriceIds("drop", "pro")?.yearly).toBe("price_drop_pro_yearly_v2")
        expect(getStripePriceId("drop", "pro", "yearly")).toBe("price_drop_pro_yearly_v2")
    })

    it("resolves a price ID back to its plan, including per-seat Business", () => {
        vi.stubEnv("STRIPE_FORM_PLUS_MONTHLY_PRICE_ID", "price_form_plus_m")
        vi.stubEnv("STRIPE_BUSINESS_YEARLY_PRICE_ID", "price_business_y")

        expect(getPlanFromPriceId("price_form_plus_m")).toEqual({ product: "form", tier: "plus" })
        expect(getPlanFromPriceId("price_business_y")).toEqual({ product: "business", tier: "pro" })
        expect(getPlanFromPriceId("price_unknown")).toBeNull()
    })

    it("returns the Business seat price per frequency and null when unset", () => {
        vi.stubEnv("STRIPE_BUSINESS_MONTHLY_PRICE_ID", "price_business_m")
        vi.stubEnv("STRIPE_BUSINESS_YEARLY_PRICE_ID", "")

        expect(getBusinessPriceId("monthly")).toBe("price_business_m")
        expect(getBusinessPriceId("yearly")).toBeNull()
    })

    it("rejects a configured value that isn't a Stripe price ID", () => {
        vi.stubEnv("STRIPE_ALIAS_PLUS_MONTHLY_PRICE_ID", "prod_not_a_price")

        expect(getStripePriceId("alias", "plus", "monthly")).toBeNull()
    })
})
