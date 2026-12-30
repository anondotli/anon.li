import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
    getSession: vi.fn(),
    betterAuthGetSession: vi.fn(),
    findSoleOwnerOrganizations: vi.fn(),
    requestDeletion: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({ getSession: m.getSession }))
vi.mock("@/lib/auth/server", () => ({ auth: { api: { getSession: m.betterAuthGetSession } } }))
vi.mock("@/lib/data/auth", () => ({
    getAuthUserState: vi.fn(async () => ({ id: "user-1", banned: false })),
    getOrganizationSuspension: vi.fn(),
}))
vi.mock("@/lib/infra/rate-limit", () => ({ rateLimit: vi.fn(async () => null), isRateLimitOutage: () => false }))
vi.mock("@/lib/prisma", () => ({ prisma: {} }))
vi.mock("@/lib/services/two-factor", () => ({ TwoFactorService: { isEnabled: vi.fn(async () => false) } }))
vi.mock("@/lib/services/deletion", () => ({
    DeletionService: {
        findSoleOwnerOrganizations: m.findSoleOwnerOrganizations,
        requestDeletion: m.requestDeletion,
    },
}))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }))

import { deleteAccountAction } from "@/actions/settings"

const sessionCreatedAgo = (ms: number) =>
    m.betterAuthGetSession.mockResolvedValue({
        session: { id: "session-1", createdAt: new Date(Date.now() - ms) },
        user: { id: "user-1", email: "user@example.com" },
    })

beforeEach(() => {
    vi.clearAllMocks()
    m.getSession.mockResolvedValue({
        user: { id: "user-1", twoFactorEnabled: false },
        twoFactorVerified: false,
        activeOrganizationId: null,
    })
    m.findSoleOwnerOrganizations.mockResolvedValue([])
})

describe("deleteAccountAction", () => {
    it("refuses a session that is not recent, before touching the account", async () => {
        sessionCreatedAgo(5 * 60 * 60 * 1000)

        await expect(deleteAccountAction()).resolves.toEqual({
            code: "SESSION_NOT_FRESH",
            error: "For your security, sign in again before deleting your account.",
        })
        expect(m.requestDeletion).not.toHaveBeenCalled()
    })

    it("deletes the account from a recent session", async () => {
        sessionCreatedAgo(60_000)

        await expect(deleteAccountAction()).resolves.toMatchObject({ success: true })
        expect(m.requestDeletion).toHaveBeenCalledWith("user-1")
    })
})
