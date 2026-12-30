import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GET, revalidate } from "@/app/.well-known/security.txt/route"

describe("security.txt", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: new Date("2026-12-26T00:00:00Z") })
    })
    afterEach(() => {
        vi.useRealTimers()
    })

    it("publishes a contact and an expiry that stays ahead of the cached copy", async () => {
        const response = GET()
        const body = await response.text()

        expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8")
        expect(body).toMatch(/^Contact: mailto:security@anon\.li$/m)

        const expires = Date.parse(body.match(/^Expires: (.+)$/m)![1]!)
        // RFC 9116 recommends less than a year; the page must be regenerated
        // long before the date it carries.
        expect(expires - Date.now()).toBeLessThan(365 * 86_400_000)
        expect(expires - Date.now()).toBeGreaterThan(revalidate * 1000)
    })
})
