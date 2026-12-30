import type { Ratelimit } from "@upstash/ratelimit"
import { describe, it, expect, vi } from "vitest"

import { checkRateLimit, rateLimit, rateLimiters } from "@/lib/infra/rate-limit"

// A limiter whose backing store (Upstash/Redis) is unreachable.
function throwingLimiter(): Ratelimit {
    return {
        limit: vi.fn().mockRejectedValue(new Error("Redis unreachable")),
    } as unknown as Ratelimit
}

// What @upstash/ratelimit resolves with when Redis accepts the connection but
// never answers.
const TIMED_OUT = {
    success: true,
    limit: 0,
    remaining: 0,
    reset: 0,
    pending: Promise.resolve(),
    reason: "timeout" as const,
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

    it("treats a Redis timeout as an outage, not as an allowed request", async () => {
        const signIn = vi.spyOn(rateLimiters.signIn, "limit").mockResolvedValueOnce(TIMED_OUT)
        const download = vi.spyOn(rateLimiters.download, "limit").mockResolvedValueOnce(TIMED_OUT)

        expect((await rateLimit("signIn", "203.0.113.7"))?.status).toBe(503)
        expect(await rateLimit("download", "203.0.113.7")).toBeNull()

        signIn.mockRestore()
        download.mockRestore()
    })

    it("logs which limiter failed but not the visitor's IP address", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {})
        vi.stubEnv("LOG_LEVEL", "error")
        const limit = vi
            .spyOn(rateLimiters.download, "limit")
            .mockRejectedValueOnce(
                new Error('quota exceeded, command was: ["evalsha","x","1","ratelimit:download:203.0.113.7:1"]'),
            )

        await rateLimit("download", "203.0.113.7")

        const entry = String(log.mock.calls[0]?.[0])
        expect(entry).toContain('"limiter":"download"')
        expect(entry).toContain("quota exceeded")
        expect(entry).not.toContain("203.0.113.7")

        limit.mockRestore()
        log.mockRestore()
        vi.unstubAllEnvs()
    })

    it.each(["emailResend", "orgInvite", "dropShareEmail"] as const)(
        "fails CLOSED for the %s email limiter",
        async (type) => {
            const limit = vi.spyOn(rateLimiters[type], "limit").mockRejectedValueOnce(new Error("Redis unreachable"))

            const result = await rateLimit(type, "opaque-auth-identifier")

            expect(result?.status).toBe(503)
            limit.mockRestore()
        },
    )

    it("fails CLOSED for the guest drop allocation limiter, the only daily bound on guest storage", async () => {
        const limit = vi
            .spyOn(rateLimiters.dropCreateGuest, "limit")
            .mockRejectedValueOnce(new Error("Redis unreachable"))

        const result = await rateLimit("dropCreateGuest", "203.0.113.7")

        expect(result?.status).toBe(503)
        limit.mockRestore()
    })
})
