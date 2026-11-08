import type { Ratelimit } from "@upstash/ratelimit"
import { describe, it, expect, vi } from "vitest"

import { checkRateLimit, rateLimit, rateLimiters } from "@/lib/infra/rate-limit"

// A limiter whose backing store (Upstash/Redis) is unreachable.
function throwingLimiter(): Ratelimit {
    return {
        limit: vi.fn().mockRejectedValue(new Error("Redis unreachable")),
    } as unknown as Ratelimit
}

describe("checkRateLimit behavior on Redis outage", () => {
    it("fails OPEN (allows the request) for non-critical limiters", async () => {
        const result = await checkRateLimit(throwingLimiter(), "ip:1.2.3.4", false)
        expect(result).toBeNull()
    })

    it("defaults to fail-open when failClosed is not specified", async () => {
        const result = await checkRateLimit(throwingLimiter(), "ip:1.2.3.4")
        expect(result).toBeNull()
    })

    it("fails CLOSED (503) for auth-critical limiters", async () => {
        const result = await checkRateLimit(throwingLimiter(), "email:victim@example.com", true)
        expect(result).not.toBeNull()
        expect(result!.status).toBe(503)
    })

    it.each(["emailResend", "orgInvite"] as const)("fails CLOSED for the %s auth-email limiter", async (type) => {
        const limit = vi.spyOn(rateLimiters[type], "limit").mockRejectedValueOnce(new Error("Redis unreachable"))

        const result = await rateLimit(type, "opaque-auth-identifier")

        expect(result?.status).toBe(503)
        limit.mockRestore()
    })

    it("fails CLOSED for the guest drop allocation limiter, the only daily bound on guest storage", async () => {
        const limit = vi
            .spyOn(rateLimiters.dropCreateGuest, "limit")
            .mockRejectedValueOnce(new Error("Redis unreachable"))

        const result = await rateLimit("dropCreateGuest", "203.0.113.7")

        expect(result?.status).toBe(503)
        limit.mockRestore()
    })
})
