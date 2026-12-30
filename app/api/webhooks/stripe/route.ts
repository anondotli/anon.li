import { headers } from "next/headers"
import { NextResponse } from "next/server"
import type Stripe from "stripe"

import { stripe } from "@/lib/billing/stripe"
import { env } from "@/lib/env"
import { IN_PROGRESS_RETRY_AFTER_SECONDS, webhookEventLedger } from "@/lib/infra/webhook-events"
import { createLogger } from "@/lib/logger"
import { handleStripeEvent, PermanentWebhookError } from "@/lib/services/billing/stripe-webhook"

const logger = createLogger("StripeWebhook")

// Stripe retries failed deliveries; claims make each event take effect once.
const events = webhookEventLedger("stripe:event")

export async function POST(req: Request) {
    const body = await req.text()
    const signature = (await headers()).get("Stripe-Signature") as string

    let event: Stripe.Event

    try {
        event = stripe.webhooks.constructEvent(body, signature, env.STRIPE_WEBHOOK_SECRET)
    } catch (error: unknown) {
        logger.error("Webhook signature verification failed", error)
        return new NextResponse("Webhook signature verification failed", { status: 400 })
    }

    // Atomically claim the event - prevents duplicate processing across workers
    const claim = await events.claim(event.id)
    if (claim === "done") {
        logger.info("Skipping already processed event", { eventId: event.id })
        return new NextResponse(null, { status: 200 })
    }
    if (claim === "in_progress") {
        return new NextResponse(null, {
            status: 503,
            headers: { "Retry-After": String(IN_PROGRESS_RETRY_AFTER_SECONDS) },
        })
    }

    try {
        await handleStripeEvent(event)
    } catch (error) {
        logger.error("Webhook handler failed", error, {
            eventId: event.id,
            eventType: event.type,
        })

        // Permanent errors won't be fixed by retrying - return 200 to stop retries
        if (error instanceof PermanentWebhookError) {
            await events.markProcessed(event.id)
            return new NextResponse(null, { status: 200 })
        }

        // Transient errors - release claim so Stripe retry can re-process
        await events.release(event.id)
        return new NextResponse(null, { status: 500 })
    }

    // Mark as permanently processed after successful completion
    await events.markProcessed(event.id)

    return new NextResponse(null, { status: 200 })
}
