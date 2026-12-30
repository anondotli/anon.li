import type { Instrumentation } from "next"

import { unsetFeatureSettings, validateServerEnv, validateClientEnv } from "@/lib/env"
import { createLogger } from "@/lib/logger"

const logger = createLogger("Server")

export async function register() {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        validateServerEnv()
        // Server-side PostHog (error tracking + server events). Dynamically
        // imported inside the nodejs guard so posthog-node and the server-only
        // sink never enter the edge/client module graph. No-op unless
        // NEXT_PUBLIC_POSTHOG_KEY is set.
        const { initPostHogServer } = await import("@/lib/analytics/posthog.server")
        initPostHogServer()

        const unset = unsetFeatureSettings()
        if (process.env.NODE_ENV === "production" && unset.length > 0) {
            // In the message, because the logger redacts long names inside data.
            logger.warn(`Features are off because these settings are unset: ${unset.join(", ")}`)
        }
    }
    validateClientEnv()
}

/**
 * Errors nothing caught: page renders, server actions, route handlers. The
 * logger redacts them and forwards them to error tracking. Only the route
 * pattern is recorded; the real path and headers can hold ids and credentials.
 */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
    logger.error("Unhandled request error", error, {
        digest: (error as { digest?: unknown } | null)?.digest,
        method: request.method,
        routePath: context.routePath,
        routeType: context.routeType,
    })
}
