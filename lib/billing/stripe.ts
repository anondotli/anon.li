import "server-only"

import Stripe from "stripe"

import { env } from "@/lib/env"

let client: Stripe | null = null

function getClient(): Stripe {
    client ??= new Stripe(env.STRIPE_SECRET_KEY, {
        typescript: true,
        timeout: 15_000, // 15s timeout for Stripe API calls
    })
    return client
}

/**
 * The Stripe client, created on first use: importing billing code never
 * requires Stripe configuration, and `env` reports a missing key the first
 * time a Stripe call needs it.
 */
export const stripe: Stripe = new Proxy({} as Stripe, {
    get: (_target, property) => Reflect.get(getClient(), property) as unknown,
})
