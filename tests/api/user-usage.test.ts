import { beforeEach, describe, expect, it, vi } from "vitest"

const auth = vi.fn()
const rateLimit = vi.fn()
const readApiQuota = vi.fn()
const checkApiQuota = vi.fn()

const prismaUserFindUnique = vi.fn()
const prismaOrganizationFindUnique = vi.fn()

vi.mock("@/lib/auth/session", () => ({ getSession: auth }))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        user: { findUnique: prismaUserFindUnique },
        organization: { findUnique: prismaOrganizationFindUnique },
    },
}))

vi.mock("@/lib/infra/rate-limit", () => ({
    rateLimit,
    rateLimiters: {},
}))

vi.mock("@/lib/api/quota", () => ({ readApiQuota, checkApiQuota }))

const REMAINING = { alias: 450, drop: 475, form: 500 }
const teamSubscription = { status: "active", product: "business", tier: "pro", currentPeriodEnd: null }

const get = async (query = "") => {
    const { GET } = await import("@/app/api/user/usage/route")
    return GET(new Request(`https://anon.li/api/user/usage${query}`))
}

describe("GET /api/user/usage", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        auth.mockResolvedValue({
            user: { id: "user-123", twoFactorEnabled: false },
            activeOrganizationId: "org-1",
            activeOrgEnforce2FA: false,
        })
        rateLimit.mockResolvedValue(null)
        // Shape shared by both consumers of user.findUnique: requireSession →
        // getAuthUserState (needs memberships + no deletionRequest) and
        // getUserById (destructures memberships/subscriptions).
        prismaUserFindUnique.mockResolvedValue({ subscriptions: [], memberships: [] })
        prismaOrganizationFindUnique.mockResolvedValue({ storageUsed: BigInt(0), subscriptions: [teamSubscription] })
        readApiQuota.mockImplementation(async (_id: string, _subject: unknown, type: keyof typeof REMAINING) => ({
            success: true,
            limit: 500,
            remaining: REMAINING[type],
            reset: new Date("2026-04-16T00:00:00.000Z"),
        }))
    })

    it("reads all three quotas of the user without consuming monthly API quota", async () => {
        const response = await get()
        const body = await response.json()

        expect(response.status).toBe(200)
        expect(body.alias.used).toBe(50)
        expect(body.drop.used).toBe(25)
        expect(body.form.used).toBe(0)
        // Personal by default, even while a team is active.
        for (const type of ["alias", "drop", "form"]) {
            expect(readApiQuota).toHaveBeenCalledWith("user-123", { subscriptions: [] }, type)
        }
        expect(checkApiQuota).not.toHaveBeenCalled()
    })

    it("reads the team's quota for scope=active", async () => {
        const response = await get("?scope=active")

        expect(response.status).toBe(200)
        for (const type of ["alias", "drop", "form"]) {
            expect(readApiQuota).toHaveBeenCalledWith(
                "org-1",
                expect.objectContaining({ subscriptions: [teamSubscription], referralPlusUntil: null }),
                type,
            )
        }
    })

    it("falls back to the user for scope=active without a team", async () => {
        auth.mockResolvedValue({
            user: { id: "user-123", twoFactorEnabled: false },
            activeOrganizationId: null,
            activeOrgEnforce2FA: false,
        })

        await get("?scope=active")

        expect(readApiQuota).toHaveBeenCalledWith("user-123", { subscriptions: [] }, "alias")
    })

    it("refuses the team's quota while the team's 2FA policy is not met", async () => {
        auth.mockResolvedValue({
            user: { id: "user-123", twoFactorEnabled: false },
            activeOrganizationId: "org-1",
            activeOrgEnforce2FA: true,
        })

        expect((await get("?scope=active")).status).toBe(403)
        expect(readApiQuota).not.toHaveBeenCalled()
    })
})
