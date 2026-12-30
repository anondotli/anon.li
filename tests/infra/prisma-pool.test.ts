import { beforeEach, describe, expect, it, vi } from "vitest"

// tests/setup.ts mocks @/lib/prisma globally; this file tests the real module.
vi.unmock("@/lib/prisma")

const { PrismaPg, PrismaClient, sink } = vi.hoisted(() => ({
    PrismaPg: vi.fn(),
    PrismaClient: vi.fn(),
    sink: vi.fn(),
}))
vi.mock("@prisma/adapter-pg", () => ({ PrismaPg }))
vi.mock("@prisma/client", () => ({ PrismaClient }))

describe("database pool", () => {
    beforeEach(() => {
        vi.resetModules()
        vi.stubEnv("DATABASE_URL", "postgresql://user:pass@localhost:5432/anonli")
        globalThis.prisma = undefined
    })

    it("bounds the wait for a connection and pins the session to UTC", async () => {
        await import("@/lib/prisma")

        const [config] = PrismaPg.mock.calls.at(-1)!
        expect(config.connectionTimeoutMillis).toBeGreaterThan(0)
        expect(config.options).toBe("-c TimeZone=UTC")
    })

    it("logs an idle connection that fails", async () => {
        const { setErrorSink } = await import("@/lib/logger")
        setErrorSink(sink)
        await import("@/lib/prisma")

        const [, options] = PrismaPg.mock.calls.at(-1)!
        const error = new Error("terminating connection due to administrator command")
        options.onPoolError(error)

        expect(sink).toHaveBeenCalledWith("Database", expect.any(String), error, undefined)
        setErrorSink(null)
    })
})
