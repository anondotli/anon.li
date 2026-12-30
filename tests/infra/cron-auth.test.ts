import crypto from "node:crypto"

import { describe, expect, it, vi } from "vitest"

import { validateCronAuth } from "@/lib/infra/cron-auth"

const SECRET = "a-production-length-test-cron-secret"

describe("validateCronAuth", () => {
    it("accepts the base secret the timers send", () => {
        vi.stubEnv("CRON_SECRET", SECRET)
        const request = new Request("https://example.com/api/cron/cleanup", {
            headers: { authorization: `Bearer ${SECRET}` },
        })

        expect(validateCronAuth(request, "cleanup")).toBe(true)
    })

    it("accepts only the matching scope-derived token", () => {
        vi.stubEnv("CRON_SECRET", SECRET)
        const token = crypto.createHmac("sha256", SECRET).update("cron:cleanup").digest("hex")
        const request = new Request("https://example.com/api/cron/cleanup", {
            headers: { authorization: `Bearer ${token}` },
        })

        expect(validateCronAuth(request, "cleanup")).toBe(true)
        expect(validateCronAuth(request, "billing")).toBe(false)
    })

    it.each([
        "Basic a-production-length-test-cron-secret",
        "Bearer a-production-length-test-cron-secret extra",
        "Bearer  a-production-length-test-cron-secret",
        "Bearer ",
    ])("rejects malformed authorization header: %s", (authorization) => {
        vi.stubEnv("CRON_SECRET", SECRET)
        const request = new Request("https://example.com/api/cron/cleanup", {
            headers: { authorization },
        })

        expect(validateCronAuth(request, "cleanup")).toBe(false)
    })
})
