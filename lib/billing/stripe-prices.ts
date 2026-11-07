/**
 * Server-side Stripe Price ID Configuration
 *
 * This file is SERVER-ONLY and should never be imported by client components.
 * It provides a safe way to look up Stripe price IDs from plan identifiers.
 */

import "server-only"
import { env } from "@/lib/env"
import { createLogger } from "@/lib/logger"

const logger = createLogger("StripePrices")

// Valid values for type safety and validation
const VALID_PRODUCTS = ["bundle", "alias", "drop", "form"] as const
const VALID_TIERS = ["plus", "pro"] as const
const VALID_FREQUENCIES = ["monthly", "yearly"] as const

export type Product = (typeof VALID_PRODUCTS)[number]
/** Products with Stripe prices: the four plan families plus per-seat Business. */
export type PlanProduct = Product | "business"
export type Tier = (typeof VALID_TIERS)[number]
export type BillingFrequency = (typeof VALID_FREQUENCIES)[number]

interface PriceIdConfig {
    monthly: string | undefined
    yearly: string | undefined
}

/**
 * Validate that a product value is valid.
 */
export function isValidProduct(value: unknown): value is Product {
    return typeof value === "string" && VALID_PRODUCTS.includes(value as Product)
}

/**
 * Validate that a tier value is valid.
 */
export function isValidTier(value: unknown): value is Tier {
    return typeof value === "string" && VALID_TIERS.includes(value as Tier)
}

/**
 * Validate that a billing frequency value is valid.
 */
export function isValidFrequency(value: unknown): value is BillingFrequency {
    return typeof value === "string" && VALID_FREQUENCIES.includes(value as BillingFrequency)
}

/**
 * Get the Stripe price ID for a given product, tier, and billing frequency.
 * This function reads environment variables at runtime, ensuring they're available
 * on the server even if they weren't at build time.
 *
 * @param product - The product type (bundle, alias, drop)
 * @param tier - The subscription tier (plus, pro)
 * @param frequency - Billing frequency (monthly, yearly)
 * @returns The Stripe price ID or null if not configured/invalid
 */
export function getStripePriceId(product: Product, tier: Tier, frequency: BillingFrequency): string | null {
    // Runtime validation to prevent injection attacks
    if (!isValidProduct(product) || !isValidTier(tier) || !isValidFrequency(frequency)) {
        logger.error("Invalid parameters", undefined, { product, tier, frequency })
        return null
    }

    const priceIds = getPlanPriceIds(product, tier)
    if (!priceIds) return null

    const priceId = frequency === "yearly" ? priceIds.yearly : priceIds.monthly

    if (priceId && !priceId.startsWith("price_")) {
        logger.error("Invalid price ID format", undefined, { priceId })
        return null
    }

    return priceId || null
}

type PriceIdEnvNames = readonly [monthly: keyof typeof env, yearly: keyof typeof env]

/** The env vars holding each plan's Stripe price IDs, as [monthly, yearly]. */
const PRICE_ID_ENV = {
    bundle: {
        plus: ["STRIPE_BUNDLE_PLUS_MONTHLY_PRICE_ID", "STRIPE_BUNDLE_PLUS_YEARLY_PRICE_ID"],
        pro: ["STRIPE_BUNDLE_PRO_MONTHLY_PRICE_ID", "STRIPE_BUNDLE_PRO_YEARLY_PRICE_ID"],
    },
    alias: {
        plus: ["STRIPE_ALIAS_PLUS_MONTHLY_PRICE_ID", "STRIPE_ALIAS_PLUS_YEARLY_PRICE_ID"],
        pro: ["STRIPE_ALIAS_PRO_MONTHLY_PRICE_ID", "STRIPE_ALIAS_PRO_YEARLY_PRICE_ID"],
    },
    drop: {
        plus: ["STRIPE_DROP_PLUS_MONTHLY_PRICE_ID", "STRIPE_DROP_PLUS_YEARLY_PRICE_ID"],
        pro: ["STRIPE_DROP_PRO_MONTHLY_PRICE_ID", "STRIPE_DROP_PRO_YEARLY_PRICE_ID"],
    },
    form: {
        plus: ["STRIPE_FORM_PLUS_MONTHLY_PRICE_ID", "STRIPE_FORM_PLUS_YEARLY_PRICE_ID"],
        pro: ["STRIPE_FORM_PRO_MONTHLY_PRICE_ID", "STRIPE_FORM_PRO_YEARLY_PRICE_ID"],
    },
    // Business is a single per-seat plan with Pro entitlements.
    business: {
        pro: ["STRIPE_BUSINESS_MONTHLY_PRICE_ID", "STRIPE_BUSINESS_YEARLY_PRICE_ID"],
    },
} as const satisfies Record<PlanProduct, Partial<Record<Tier, PriceIdEnvNames>>>

/**
 * A plan's Stripe price IDs, read from the environment at call time (never
 * captured at module load, so they're always the deployment's current values).
 */
export function getPlanPriceIds(product: PlanProduct, tier: Tier): PriceIdConfig | null {
    const names = (PRICE_ID_ENV[product] as Partial<Record<Tier, PriceIdEnvNames>>)[tier]
    if (!names) return null
    return { monthly: env[names[0]] as string | undefined, yearly: env[names[1]] as string | undefined }
}

/** The per-seat Business price ID for a billing frequency, or null if unset. */
export function getBusinessPriceId(frequency: BillingFrequency): string | null {
    const ids = getPlanPriceIds("business", "pro")
    return (frequency === "yearly" ? ids?.yearly : ids?.monthly) ?? null
}

/** Resolve the plan a Stripe price ID belongs to, or null if it's not one of ours. */
export function getPlanFromPriceId(priceId: string): { product: PlanProduct; tier: Tier } | null {
    for (const product of Object.keys(PRICE_ID_ENV) as PlanProduct[]) {
        for (const tier of VALID_TIERS) {
            const ids = getPlanPriceIds(product, tier)
            if (ids && (ids.monthly === priceId || ids.yearly === priceId)) {
                return { product, tier }
            }
        }
    }
    return null
}
