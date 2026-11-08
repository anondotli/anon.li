import "server-only"

import { rateLimit, type RateLimitKey } from "@/lib/infra/rate-limit"

import { apiError, apiRateLimitError, ErrorCodes, withApiHeaders, withNoStore } from "./response"

const PER_REQUEST_LIMIT_HEADERS = ["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "Retry-After"]

/**
 * Re-shape a lib/infra/rate-limit rejection (a legacy `{ error, message,
 * retryAfter }` body) into the API error envelope, keeping its rate-limit
 * headers: 429 RATE_LIMITED when the caller is over the limit, 503
 * SERVICE_UNAVAILABLE when a fail-closed limiter could not reach Redis.
 */
export function rateLimitedResponse(limited: Response, requestId: string): Response {
    let response: Response
    if (limited.status === 429) {
        const resetMs = Number(limited.headers.get("X-RateLimit-Reset"))
        response = apiRateLimitError(
            requestId,
            new Date(Number.isFinite(resetMs) && resetMs > 0 ? resetMs : Date.now()),
        )
    } else {
        response = apiError(
            "We couldn't verify this request right now. Please try again shortly.",
            ErrorCodes.SERVICE_UNAVAILABLE,
            requestId,
            limited.status,
        )
    }
    for (const header of PER_REQUEST_LIMIT_HEADERS) {
        const value = limited.headers.get(header)
        if (value) response.headers.set(header, value)
    }
    return withNoStore(withApiHeaders(response, requestId))
}

/**
 * Apply a limiter beyond the route's policy limiter (per IP, per target)
 * inside a withPolicy handler. Returns the error response to send, or null.
 */
export async function enforceRateLimit(
    ctx: { requestId: string },
    key: RateLimitKey,
    identifier: string,
): Promise<Response | null> {
    const limited = await rateLimit(key, identifier)
    return limited ? rateLimitedResponse(limited, ctx.requestId) : null
}
