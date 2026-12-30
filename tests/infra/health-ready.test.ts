import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { queryRaw, redisGet } = vi.hoisted(() => ({ queryRaw: vi.fn(), redisGet: vi.fn() }))

vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: queryRaw } }))
vi.mock("@/lib/infra/redis", () => ({ getRedis: () => ({ get: redisGet }) }))

import { GET } from "@/app/api/health/ready/route"

const never = () => new Promise<never>(() => {})

describe("GET /api/health/ready", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        queryRaw.mockResolvedValue([{ "?column?": 1 }])
        redisGet.mockResolvedValue(null)
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it("answers 200 when PostgreSQL and Redis respond", async () => {
        const response = await GET()

        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ status: "ok", checks: { database: "ok", redis: "ok" } })
    })

    it.each([
        ["database", queryRaw, { database: "down", redis: "ok" }],
        ["redis", redisGet, { database: "ok", redis: "down" }],
    ] as const)("answers 503 and names the %s when it hangs", async (_name, check, checks) => {
        check.mockImplementation(never)

        const pending = GET()
        await vi.advanceTimersByTimeAsync(3_000)
        const response = await pending

        expect(response.status).toBe(503)
        expect(await response.json()).toMatchObject({ status: "degraded", checks })
    })

    it("answers 503 when a dependency refuses the connection", async () => {
        queryRaw.mockRejectedValue(new Error("ECONNREFUSED"))

        const response = await GET()

        expect(response.status).toBe(503)
    })
})
