/**
 * One id per request, from the edge to the logs: proxy.ts assigns it (always
 * overwriting a client-supplied value) and forwards it as `x-request-id`;
 * route and server-action wrappers read it back, and run their handler inside
 * a request context so every log line carries it. Routes also return it as
 * `X-Request-Id` and in response `meta`. Runs in both the edge (proxy) and
 * Node runtimes.
 */

export const REQUEST_ID_HEADER = "x-request-id"

const REQUEST_ID_PATTERN = /^req_[0-9a-f]{16}$/

export function generateRequestId(): string {
    return `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`
}

/** The id the proxy assigned to this request, or a fresh one when it didn't pass through the proxy. */
export function requestIdFrom(request: Request): string {
    return requestIdFromHeaders(request.headers)
}

/** {@link requestIdFrom} for code that only has the request headers (server actions). */
export function requestIdFromHeaders(headers: Pick<Headers, "get">): string {
    const forwarded = headers.get(REQUEST_ID_HEADER)
    return forwarded && REQUEST_ID_PATTERN.test(forwarded) ? forwarded : generateRequestId()
}
