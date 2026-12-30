/** The monthly API limiters enforce the numbers of config/plans.ts, per product and tier. */
import { describe, expect, it, vi } from "vitest"

const windows = vi.hoisted(() => new Map<string, number>())

vi.mock("@upstash/ratelimit", () => ({
    Ratelimit: class {
        static slidingWindow = (tokens: number) => tokens
        constructor(options: { prefix: string; limiter: number }) {
            windows.set(options.prefix, options.limiter)
        }
    },
}))
vi.mock("@/config/plans", () => {
    const limits = (base: number) => ({
        free: { apiRequests: base + 1 },
        plus: { apiRequests: base + 2 },
        pro: { apiRequests: base + 3 },
    })
    return { ALIAS_LIMITS: limits(10), DROP_LIMITS: limits(20), FORM_LIMITS: limits(30) }
})

import "@/lib/infra/rate-limit"

describe("monthly API limiters", () => {
    it.each([
        ["api:monthly", 10],
        ["api:drop:monthly", 20],
        ["api:form:monthly", 30],
    ])("take the limits of %s from the plan configuration", (prefix, base) => {
        expect(["free", "plus", "pro"].map((tier) => windows.get(`${prefix}:${tier}`))).toEqual([
            base + 1,
            base + 2,
            base + 3,
        ])
    })
})
