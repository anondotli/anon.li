/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const prisma = {
    user: {
        findUnique: vi.fn(),
    },
    alias: {
        groupBy: vi.fn(),
    },
    userSecurity: {
        findUnique: vi.fn(),
    },
    organization: {
        findUnique: vi.fn(),
    },
    drop: {
        findFirst: vi.fn(),
    },
    dropOwnerKey: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
    },
}

const getEffectiveTier = vi.fn()
const getDisplayPlanLimits = vi.fn()
const getDropLimits = vi.fn()
const getProductFromPriceId = vi.fn()
const persistOwnedDropKey = vi.fn()

class DropOwnerKeyConflictError extends Error {}

const mockPolicyContext: {
    userId: string | null
    requestId: string
    user: {
        id: string
        subscriptions: Array<{
            status: string
            product: string
            tier: string
            currentPeriodEnd: Date | null
        }>
    } | null
    apiKeyId?: string
    organizationId: string | null
    orgRole: "member" | "admin" | "owner" | null
    rateLimitHeaders: Headers | null
} = {
    userId: "user-123",
    requestId: "req-test",
    user: {
        id: "user-123",
        subscriptions: [],
    },
    apiKeyId: "api-key-123",
    organizationId: null,
    orgRole: null,
    rateLimitHeaders: null,
}

vi.mock("@/lib/route-policy", () => ({
    withPolicy:
        (_policy: unknown, handler: (ctx: unknown, routeContext: unknown) => Promise<Response>) =>
        (request: Request, routeContext?: unknown) =>
            handler(
                {
                    ...mockPolicyContext,
                    request,
                },
                routeContext,
            ),
    scopeFromContext: (ctx: typeof mockPolicyContext) => ({
        userId: ctx.userId,
        organizationId: ctx.organizationId,
        role: ctx.orgRole,
    }),
}))

vi.mock("@/lib/prisma", () => ({
    prisma,
}))

vi.mock("@/lib/limits", () => ({
    effectiveStorageLimit: (plan: number, column?: bigint | number | null) => Math.max(plan, Number(column ?? 0)),
    getEffectiveTier,
    getDisplayPlanLimits,
    getDropLimits,
    getProductFromPriceId,
    getProductTier: () => "plus",
    getFormLimitsAsync: async () => ({ forms: 10, submissionsPerMonth: 1000 }),
}))

vi.mock("@/config/plans", () => ({
    EXPIRY_LIMITS: {
        free: 7,
        plus: 30,
        pro: 90,
    },
    ALIAS_LIMITS: { plus: { apiRequests: 5000 } },
    DROP_LIMITS: { plus: { apiRequests: 5000 } },
    FORM_LIMITS: { plus: { apiRequests: 5000 } },
}))

vi.mock("@/lib/services/form", () => ({
    FormService: {
        countActiveForms: async () => 0,
        countCurrentMonthSubmissions: async () => 0,
    },
}))

vi.mock("@/lib/vault/drop-owner-keys", () => ({
    persistOwnedDropKey,
    DropOwnerKeyConflictError,
}))

async function readJson(response: Response) {
    return response.json() as Promise<{
        data?: Record<string, unknown> | Array<Record<string, unknown>>
        error?: { code?: string; message?: string }
    }>
}

describe("extension parity routes", () => {
    beforeEach(() => {
        vi.clearAllMocks()

        mockPolicyContext.userId = "user-123"
        mockPolicyContext.user = {
            id: "user-123",
            subscriptions: [],
        }
        mockPolicyContext.organizationId = null
        mockPolicyContext.orgRole = null

        getEffectiveTier.mockReturnValue("plus")
        getDisplayPlanLimits.mockReturnValue({
            random: 50,
            custom: 25,
            domains: 5,
            recipients: 10,
            apiRequests: 5000,
        })
        getDropLimits.mockReturnValue({
            maxStorage: 1024 * 1024 * 1024,
            maxFileSize: 250 * 1024 * 1024,
            features: {
                customKey: true,
                downloadLimits: true,
                noBranding: true,
                downloadNotifications: true,
            },
        })
        getProductFromPriceId.mockReturnValue("bundle")

        persistOwnedDropKey.mockResolvedValue(undefined)

        prisma.user.findUnique.mockResolvedValue({
            id: "user-123",
            email: "user@example.com",
            name: "Example User",
            subscriptions: [
                {
                    status: "active",
                    product: "bundle",
                    tier: "plus",
                    currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
                },
            ],
            storageUsed: BigInt(512),
            createdAt: new Date("2026-04-19T00:00:00.000Z"),
            _count: {
                aliases: 5,
                drops: 2,
                domains: 1,
                recipients: 2,
            },
        })
        prisma.alias.groupBy.mockResolvedValue([
            { format: "RANDOM", _count: { _all: 3 } },
            { format: "CUSTOM", _count: { _all: 2 } },
        ])
        prisma.userSecurity.findUnique.mockResolvedValue({
            id: "cmau000000000000000000001",
            vaultGeneration: 4,
        })
        prisma.drop.findFirst.mockResolvedValue({
            id: "drop-123",
        })
        prisma.dropOwnerKey.findFirst.mockResolvedValue({
            dropId: "drop-123",
            wrappedKey: "wrapped-key-123456789012345678901234",
            vaultGeneration: 4,
            organizationId: null,
            orgKeyGeneration: null,
        })
        prisma.dropOwnerKey.findMany.mockResolvedValue([
            {
                dropId: "drop-123",
                wrappedKey: "wrapped-key-123456789012345678901234",
                vaultGeneration: 4,
                organizationId: null,
                orgKeyGeneration: null,
            },
        ])
    })

    it("includes vault_configured on /api/v1/me", async () => {
        const { GET } = await import("@/app/api/v1/me/route")

        const response = await GET(new Request("http://localhost/api/v1/me"))
        const payload = await readJson(response)

        expect(response.status).toBe(200)
        expect(payload.data).toMatchObject({
            email: "user@example.com",
            tier: "plus",
            vault_configured: true,
        })
        expect(prisma.user.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({
                select: expect.objectContaining({
                    _count: {
                        select: {
                            aliases: { where: { organizationId: null } },
                            drops: { where: { organizationId: null, deletedAt: null } },
                            domains: { where: { organizationId: null } },
                            recipients: { where: { organizationId: null } },
                        },
                    },
                }),
            }),
        )
        expect(prisma.alias.groupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { userId: "user-123", organizationId: null },
            }),
        )
    })

    it("lists wrapped drop keys with extension-facing field names", async () => {
        const { GET } = await import("@/app/api/v1/vault/drop-keys/route")

        const response = await GET(new Request("http://localhost/api/v1/vault/drop-keys"))
        const payload = await readJson(response)

        expect(response.status).toBe(200)
        expect(payload.data).toEqual([
            {
                drop_id: "drop-123",
                wrapped_key: "wrapped-key-123456789012345678901234",
                vault_generation: 4,
            },
        ])
    })

    it("rejects access to another user's wrapped drop key", async () => {
        prisma.dropOwnerKey.findFirst.mockResolvedValueOnce(null)

        const { GET } = await import("@/app/api/v1/vault/drop-keys/route")
        const response = await GET(new Request("http://localhost/api/v1/vault/drop-keys?drop_id=drop-123"))
        const payload = await readJson(response)

        expect(response.status).toBe(404)
        expect(payload.error?.code).toBe("NOT_FOUND")
    })

    it("stores wrapped drop keys for the authenticated owner", async () => {
        const { POST } = await import("@/app/api/v1/vault/drop-keys/route")
        const response = await POST(
            new Request("http://localhost/api/v1/vault/drop-keys", {
                method: "POST",
                body: JSON.stringify({
                    drop_id: "drop-123",
                    wrapped_key: "wrapped-key-123456789012345678901234",
                    vault_id: "cmau000000000000000000001",
                    vault_generation: 4,
                }),
            }),
        )
        const payload = await readJson(response)

        expect(response.status).toBe(200)
        expect(persistOwnedDropKey).toHaveBeenCalledWith(
            prisma,
            "user-123",
            "drop-123",
            "wrapped-key-123456789012345678901234",
            4,
            undefined,
        )
        expect(payload.data).toEqual({
            drop_id: "drop-123",
            vault_generation: 4,
        })
    })

    it("rejects wrapped drop key writes with a mismatched vault generation", async () => {
        const { POST } = await import("@/app/api/v1/vault/drop-keys/route")
        const response = await POST(
            new Request("http://localhost/api/v1/vault/drop-keys", {
                method: "POST",
                body: JSON.stringify({
                    drop_id: "drop-123",
                    wrapped_key: "wrapped-key-123456789012345678901234",
                    vault_id: "cmau000000000000000000001",
                    vault_generation: 3,
                }),
            }),
        )
        const payload = await readJson(response)

        expect(response.status).toBe(409)
        expect(payload.error?.code).toBe("CONFLICT")
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })
})
