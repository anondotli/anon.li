import "server-only"
import { after } from "next/server"
import { PostHog } from "posthog-node"

import { env } from "@/lib/env"
import { sanitizeError, sanitizeObject, sanitizeString, setErrorSink } from "@/lib/logger"
import { publicEnv } from "@/lib/public-env"

// Server-side PostHog: error tracking (via the logger sink) + authoritative,
// ad-blocker-proof server events (e.g. subscription_activated). Singleton reused
// across warm invocations; flushAt:1/flushInterval:0 sends immediately (correct
// for serverless). Never shutdown() the singleton — flush via after() instead.
let client: PostHog | null = null

function getClient(): PostHog | null {
    if (client) return client
    const key = publicEnv.NEXT_PUBLIC_POSTHOG_KEY
    if (!key) return null
    client = new PostHog(key, {
        host: env.POSTHOG_HOST || "https://eu.i.posthog.com",
        flushAt: 1,
        flushInterval: 0,
    })
    return client
}

/**
 * The shared PostHog client instance (null when NEXT_PUBLIC_POSTHOG_KEY is
 * unset). Exposed for integrations that need the client directly, e.g.
 * @posthog/mcp's instrument(server, posthog). Same lifecycle rules apply:
 * never shutdown() it — flush via after() instead.
 */
export function getPostHogClient(): PostHog | null {
    return getClient()
}

/**
 * Capture a server-side event. Best-effort; never throws into callers.
 * Properties are sanitized with the logger's redaction before sending.
 * `timestamp` backdates an event (one-time backfill scripts only — live
 * call sites should omit it so PostHog stamps receipt time).
 */
export function captureServerEvent(
    distinctId: string,
    event: string,
    properties?: Record<string, unknown>,
    timestamp?: Date,
): void {
    const ph = getClient()
    if (!ph) return
    try {
        ph.capture({
            distinctId,
            event,
            properties: sanitizeObject(properties ?? {}) as Record<string, unknown>,
            ...(timestamp ? { timestamp } : {}),
        })
    } catch {
        // telemetry must never break the request
    }
}

/**
 * Capture a server-side event and schedule a flush once the response is sent.
 * The one-liner for live call sites (services, actions, webhooks, auth hooks).
 * Flush falls back to fire-and-forget when called outside a Next.js request
 * scope (where `after()` is unavailable); flushAt:1 sends immediately anyway,
 * so the fallback only matters for batched edge cases.
 */
export function trackServerEvent(distinctId: string, event: string, properties?: Record<string, unknown>): void {
    captureServerEvent(distinctId, event, properties)
    try {
        after(() => flushPostHog())
    } catch {
        void flushPostHog()
    }
}

/** Flush pending events (call from after() so the response isn't blocked). */
export async function flushPostHog(): Promise<void> {
    if (!client) return
    try {
        await client.flush()
    } catch {
        // ignore
    }
}

/**
 * Register the logger error sink so every logger.error(...) becomes a PostHog
 * $exception — with a redacted message (server stacks never contain the Drop key)
 * and sanitized context. Called once from instrumentation.ts. No-op without a key.
 */
export function initPostHogServer(): void {
    const ph = getClient()
    if (!ph) return

    setErrorSink((context, message, error, data) => {
        const raw = error instanceof Error ? error : new Error(message)
        const sanitizedError = sanitizeError(raw, true)
        const safe = new Error(sanitizedError.message)
        safe.name = sanitizeString(raw.name)
        if (sanitizedError.stack) safe.stack = sanitizedError.stack
        const props = sanitizeObject({ logger_context: context, message, data }) as Record<string, unknown>
        try {
            ph.captureException(safe, { distinctId: "server", properties: props })
        } catch {
            // never break logging
        }
    })
}
