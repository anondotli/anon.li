import { beforeEach, describe, expect, it, vi } from "vitest"

const { rateLimit } = vi.hoisted(() => ({ rateLimit: vi.fn() }))

vi.mock("@/lib/infra/rate-limit", () => ({ rateLimit }))

import { enforceRateLimit } from "@/lib/api/rate-limit"

describe("enforceRateLimit", () => {
    beforeEach(() => rateLimit.mockReset())

    it("lets the request through when the limiter allows it", async () => {
        rateLimit.mockResolvedValue(null)
        await expect(enforceRateLimit({ requestId: "req_1" }, "formSubmit", "1.2.3.4")).resolves.toBeNull()
        expect(rateLimit).toHaveBeenCalledWith("formSubmit", "1.2.3.4")
    })

    it("turns a rejection into the error envelope and keeps its rate-limit headers", async () => {
        const reset = Date.now() + 30_000
        rateLimit.mockResolvedValue(
            Response.json(
                { error: "Too many requests", message: "legacy", retryAfter: 30 },
                {
                    status: 429,
                    headers: { "X-RateLimit-Limit": "5", "X-RateLimit-Reset": String(reset), "Retry-After": "30" },
                },
            ),
        )

        const response = await enforceRateLimit({ requestId: "req_1" }, "formSubmit", "1.2.3.4")

        expect(response?.status).toBe(429)
        expect(await response?.json()).toEqual({
            error: { message: "Too many requests. Please slow down.", code: "RATE_LIMITED" },
            meta: { request_id: "req_1" },
        })
        expect(response?.headers.get("Retry-After")).toBe("30")
        expect(response?.headers.get("X-RateLimit-Limit")).toBe("5")
        expect(response?.headers.get("X-Request-Id")).toBe("req_1")
        expect(response?.headers.get("Cache-Control")).toContain("no-store")
    })

    it("reports a fail-closed limiter outage as 503 SERVICE_UNAVAILABLE, not as too many requests", async () => {
        rateLimit.mockResolvedValue(
            Response.json(
                { error: "Service temporarily unavailable" },
                { status: 503, headers: { "Retry-After": "30" } },
            ),
        )

        const response = await enforceRateLimit({ requestId: "req_1" }, "emailResend", "user-1")

        expect(response?.status).toBe(503)
        expect((await response?.json()).error.code).toBe("SERVICE_UNAVAILABLE")
        expect(response?.headers.get("Retry-After")).toBe("30")
    })
})
