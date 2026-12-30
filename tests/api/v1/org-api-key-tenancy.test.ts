import { beforeEach, describe, expect, it, vi } from "vitest"

type TestContext = {
    userId: string | null
    requestId: string
    apiKeyId?: string
    organizationId: string | null
    orgRole: "member" | "admin" | "owner" | null
    user: { id: string; subscriptions: [] } | null
}

const context: TestContext = {
    userId: "user-1",
    requestId: "req-tenancy",
    apiKeyId: "key-1",
    organizationId: null,
    orgRole: null,
    user: { id: "user-1", subscriptions: [] },
}

const prisma = {
    user: { findUnique: vi.fn() },
    subscription: { findFirst: vi.fn() },
    alias: { groupBy: vi.fn() },
    userSecurity: { findUnique: vi.fn() },
    organization: { findUnique: vi.fn() },
    drop: { findFirst: vi.fn(), deleteMany: vi.fn() },
    dropOwnerKey: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
}

const createDrop = vi.fn()
const persistOwnedDropKey = vi.fn()
const verifyCredentialSecret = vi.fn()
const getUserBillingState = vi.fn()
const createCheckoutSession = vi.fn()

class DropOwnerKeyConflictError extends Error {}

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => context),
)

vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/services/drop/service", () => ({
    DropService: {
        createDrop,
        listDrops: vi.fn(),
    },
}))
vi.mock("@/lib/vault/drop-owner-keys", () => ({
    DropOwnerKeyConflictError,
    persistOwnedDropKey,
}))
vi.mock("@/lib/vault/server", () => ({ verifyCredentialSecret }))
vi.mock("@/lib/services/drop/upload-token", () => ({ issueUploadToken: vi.fn() }))
vi.mock("@/lib/auth/turnstile", () => ({ getTurnstileError: vi.fn() }))
vi.mock("@/lib/infra/rate-limit", () => ({
    checkRateLimit: vi.fn(),
    getClientIp: vi.fn(),
    rateLimiters: {},
}))
vi.mock("@/lib/billing/limits", () => ({
    getDropLimits: vi.fn(),
    getEffectiveTier: vi.fn(),
    getPlanLimits: vi.fn(),
}))
vi.mock("@/lib/data/user", () => ({ getUserBillingState }))
vi.mock("@/lib/billing/stripe-prices", () => ({ getStripePriceId: vi.fn(() => "price-1") }))
vi.mock("@/lib/billing/stripe", () => ({
    stripe: {
        promotionCodes: { list: vi.fn() },
        checkout: { sessions: { create: createCheckoutSession } },
    },
}))

const VAULT_ID = "cmau000000000000000000001"
const WRAPPED_KEY = "wrapped-key-123456789012345678901234"

function usePersonalScope() {
    context.organizationId = null
    context.orgRole = null
}

function useOrgScope() {
    context.organizationId = "org-1"
    context.orgRole = "member"
}

/** What a team API key sends with a key wrapped to the team's current key. */
const TEAM_KEY = { org_key_generation: 7 }

function dropKeyRequest(fields: Record<string, unknown> = {}) {
    return new Request("https://anon.li/api/v1/vault/drop-keys", {
        method: "POST",
        body: JSON.stringify({
            drop_id: "drop-1",
            wrapped_key: WRAPPED_KEY,
            vault_id: VAULT_ID,
            vault_generation: 4,
            ...fields,
        }),
    })
}

function createDropRequest(ownerKeyFields: Record<string, unknown> = {}) {
    return new Request("https://anon.li/api/v1/drop", {
        method: "POST",
        body: JSON.stringify({
            iv: "AAAAAAAAAAAAAAAA",
            owner_key: {
                wrapped_key: WRAPPED_KEY,
                vault_id: VAULT_ID,
                vault_generation: 4,
                ...ownerKeyFields,
            },
        }),
    })
}

beforeEach(() => {
    vi.clearAllMocks()
    context.userId = "user-1"
    context.apiKeyId = "key-1"
    context.user = { id: "user-1", subscriptions: [] }
    usePersonalScope()

    prisma.userSecurity.findUnique.mockResolvedValue({ id: VAULT_ID, vaultGeneration: 4 })
    prisma.organization.findUnique.mockResolvedValue({ orgKeyGeneration: 7 })
    prisma.drop.findFirst.mockResolvedValue({ userId: "user-1", organizationId: null })
    prisma.drop.deleteMany.mockResolvedValue({ count: 1 })
    prisma.dropOwnerKey.findMany.mockResolvedValue([])
    prisma.dropOwnerKey.findUnique.mockResolvedValue(null)
    // The transaction hands out the same client, so key writes look alike in both scopes.
    prisma.$transaction.mockImplementation((write: (tx: typeof prisma) => unknown) => write(prisma))
    prisma.$queryRaw.mockResolvedValue([{ orgKeyGeneration: 7 }])
    prisma.subscription.findFirst.mockResolvedValue(null)
    createDrop.mockResolvedValue({ dropId: "drop-1", expiresAt: null })
    persistOwnedDropKey.mockResolvedValue(undefined)
    verifyCredentialSecret.mockResolvedValue(true)
    getUserBillingState.mockResolvedValue({ email: "user@example.com", stripeCustomerId: null })
    createCheckoutSession.mockResolvedValue({ url: "https://checkout.example/session" })
})

describe("v1 drop-owner-key tenancy", () => {
    it("keeps personal and organization key lists in separate scopes", async () => {
        const { GET } = await import("@/app/api/v1/vault/drop-keys/route")

        await GET(new Request("https://anon.li/api/v1/vault/drop-keys"))
        expect(prisma.dropOwnerKey.findMany).toHaveBeenLastCalledWith(
            expect.objectContaining({
                where: {
                    userId: "user-1",
                    organizationId: null,
                    drop: { userId: "user-1", organizationId: null },
                },
            }),
        )

        useOrgScope()
        await GET(new Request("https://anon.li/api/v1/vault/drop-keys"))
        expect(prisma.dropOwnerKey.findMany).toHaveBeenLastCalledWith(
            expect.objectContaining({
                where: {
                    organizationId: "org-1",
                    drop: { organizationId: "org-1" },
                },
            }),
        )
    })

    it("rejects an organization write aimed outside the active organization", async () => {
        useOrgScope()
        prisma.drop.findFirst.mockResolvedValueOnce(null)
        const { POST } = await import("@/app/api/v1/vault/drop-keys/route")

        const response = await POST(dropKeyRequest())

        expect(response.status).toBe(404)
        expect(prisma.drop.findFirst).toHaveBeenCalledWith({
            where: { id: "drop-1", organizationId: "org-1" },
            select: { userId: true, organizationId: true },
        })
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    it("binds an organization key write to the team, not to the caller's vault", async () => {
        useOrgScope()
        const { POST } = await import("@/app/api/v1/vault/drop-keys/route")

        const response = await POST(dropKeyRequest(TEAM_KEY))

        expect(response.status).toBe(201)
        expect(prisma.userSecurity.findUnique).not.toHaveBeenCalled()
        expect(persistOwnedDropKey).toHaveBeenCalledWith(prisma, "user-1", "drop-1", WRAPPED_KEY, 4, {
            organizationId: "org-1",
            orgKeyGeneration: 7,
        })
    })

    // Without it the key is wrapped to a personal vault, which no teammate can open.
    it("refuses a team key write that does not name the team key generation", async () => {
        useOrgScope()
        const { POST: storeKey } = await import("@/app/api/v1/vault/drop-keys/route")
        const { POST: createWithKey } = await import("@/app/api/v1/drop/route")

        for (const response of [await storeKey(dropKeyRequest()), await createWithKey(createDropRequest())]) {
            expect(response.status).toBe(400)
            const { error } = await response.json()
            expect(error).toMatchObject({ code: "VALIDATION_ERROR" })
            expect(error.message).toContain("org_key_generation")
        }
        expect(createDrop).not.toHaveBeenCalled()
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    describe("replacing a team drop's stored key", () => {
        const storeAs = async (userId: string, orgRole: TestContext["orgRole"]) => {
            Object.assign(context, { userId, organizationId: "org-1", orgRole })
            const { POST } = await import("@/app/api/v1/vault/drop-keys/route")
            return (await POST(dropKeyRequest(TEAM_KEY))).status
        }

        beforeEach(() => {
            prisma.drop.findFirst.mockResolvedValue({ userId: "creator", organizationId: "org-1" })
            prisma.dropOwnerKey.findUnique.mockResolvedValue({ organizationId: "org-1" })
        })

        it("is refused to a member who did not create the drop", async () => {
            expect(await storeAs("member-2", "member")).toBe(403)
            expect(persistOwnedDropKey).not.toHaveBeenCalled()
        })

        it.each([
            ["the drop's creator", "creator", "member"],
            ["an admin", "admin-1", "admin"],
        ] as const)("is allowed to %s", async (_name, userId, orgRole) => {
            expect(await storeAs(userId, orgRole)).toBe(201)
            expect(persistOwnedDropKey).toHaveBeenCalledTimes(1)
        })

        it("does not stop a member from storing the first key", async () => {
            prisma.dropOwnerKey.findUnique.mockResolvedValue(null)
            expect(await storeAs("member-2", "member")).toBe(201)
        })
    })

    it("accepts the current org_key_generation and refuses any other", async () => {
        useOrgScope()
        const { POST: storeKey } = await import("@/app/api/v1/vault/drop-keys/route")
        const { POST: createWithKey } = await import("@/app/api/v1/drop/route")

        expect((await storeKey(dropKeyRequest({ org_key_generation: 7 }))).status).toBe(201)
        expect((await createWithKey(createDropRequest({ org_key_generation: 7 }))).status).toBe(201)
        expect(persistOwnedDropKey).toHaveBeenCalledTimes(2)

        createDrop.mockClear()
        for (const response of [
            await storeKey(dropKeyRequest({ org_key_generation: 6 })),
            await createWithKey(createDropRequest({ org_key_generation: 6 })),
        ]) {
            expect(response.status).toBe(409)
            expect((await response.json()).error.code).toBe("ORG_KEY_GENERATION_MISMATCH")
        }
        expect(createDrop).not.toHaveBeenCalled()
        expect(persistOwnedDropKey).toHaveBeenCalledTimes(2)
    })

    it("refuses a key for the old generation when a rotation lands before it is stored", async () => {
        useOrgScope()
        prisma.$queryRaw.mockResolvedValue([{ orgKeyGeneration: 8 }])
        const { POST: storeKey } = await import("@/app/api/v1/vault/drop-keys/route")
        const { POST: createWithKey } = await import("@/app/api/v1/drop/route")

        const stored = await storeKey(dropKeyRequest(TEAM_KEY))
        expect(stored.status).toBe(409)
        expect((await stored.json()).error.code).toBe("ORG_KEY_GENERATION_MISMATCH")

        const created = await createWithKey(createDropRequest(TEAM_KEY))
        expect(created.status).toBe(409)
        expect((await created.json()).error.code).toBe("ORG_KEY_GENERATION_MISMATCH")
        expect(prisma.drop.deleteMany).toHaveBeenCalledWith({
            where: { id: "drop-1", userId: "user-1", uploadComplete: false },
        })

        expect(persistOwnedDropKey).not.toHaveBeenCalled()
        // The org row is written, not just read, so a waiting rotation has to retry.
        // The drop comes first, as when a file is added: the other order deadlocks.
        const statements = prisma.$queryRaw.mock.calls.slice(-2).map(([sql]) => (sql as TemplateStringsArray).join("?"))
        expect(statements).toEqual([
            expect.stringMatching(/FROM "drops".*FOR KEY SHARE/),
            expect.stringContaining('UPDATE "organizations"'),
        ])
    })

    it("refuses a key wrapped for a team in personal scope", async () => {
        const { POST } = await import("@/app/api/v1/vault/drop-keys/route")

        expect((await POST(dropKeyRequest({ org_key_generation: 7 }))).status).toBe(409)
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    it("refuses a personal key wrapped to another vault, or without a vault", async () => {
        const { POST } = await import("@/app/api/v1/vault/drop-keys/route")

        expect((await POST(dropKeyRequest({ vault_id: "cmau000000000000000000002" }))).status).toBe(409)
        prisma.userSecurity.findUnique.mockResolvedValue(null)
        expect((await POST(dropKeyRequest())).status).toBe(404)
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    it("hides a key that belongs to another owner behind a 404", async () => {
        const { POST } = await import("@/app/api/v1/vault/drop-keys/route")
        persistOwnedDropKey.mockRejectedValueOnce(new DropOwnerKeyConflictError())
        expect((await POST(dropKeyRequest())).status).toBe(404)

        useOrgScope()
        prisma.dropOwnerKey.findUnique.mockResolvedValue({ organizationId: null })
        expect((await POST(dropKeyRequest(TEAM_KEY))).status).toBe(404)
        expect(persistOwnedDropKey).toHaveBeenCalledTimes(1)
    })

    it("keeps personal key writes explicitly personal", async () => {
        const { POST } = await import("@/app/api/v1/vault/drop-keys/route")

        const response = await POST(dropKeyRequest())

        expect(response.status).toBe(201)
        expect(prisma.drop.findFirst).toHaveBeenCalledWith({
            where: { id: "drop-1", userId: "user-1", organizationId: null },
            select: { userId: true, organizationId: true },
        })
        expect(persistOwnedDropKey).toHaveBeenCalledWith(prisma, "user-1", "drop-1", WRAPPED_KEY, 4, undefined)
    })

    it("binds owner-key persistence during organization drop creation", async () => {
        useOrgScope()
        const { POST } = await import("@/app/api/v1/drop/route")

        const response = await POST(createDropRequest(TEAM_KEY))

        expect(response.status).toBe(201)
        expect(prisma.userSecurity.findUnique).not.toHaveBeenCalled()
        expect(createDrop).toHaveBeenCalledWith(
            { userId: "user-1", organizationId: "org-1", role: "member" },
            expect.objectContaining({ iv: "AAAAAAAAAAAAAAAA" }),
        )
        expect(persistOwnedDropKey).toHaveBeenCalledWith(prisma, "user-1", "drop-1", WRAPPED_KEY, 4, {
            organizationId: "org-1",
            orgKeyGeneration: 7,
        })
    })

    it("retains personal vault validation during personal drop creation", async () => {
        const { POST } = await import("@/app/api/v1/drop/route")

        const response = await POST(createDropRequest())

        expect(response.status).toBe(201)
        expect(prisma.userSecurity.findUnique).toHaveBeenCalledWith({
            where: { userId: "user-1" },
            select: { id: true, vaultGeneration: true },
        })
        expect(prisma.organization.findUnique).not.toHaveBeenCalled()
        expect(persistOwnedDropKey).toHaveBeenCalledWith(prisma, "user-1", "drop-1", WRAPPED_KEY, 4, undefined)
    })
})

describe("personal-only v1 endpoints", () => {
    it("rejects organization API keys before reading personal data or starting checkout", async () => {
        useOrgScope()
        const [{ POST: unlock }, { GET: me }, { POST: checkout }] = await Promise.all([
            import("@/app/api/v1/vault/unlock/route"),
            import("@/app/api/v1/me/route"),
            import("@/app/api/v1/checkout/route"),
        ])

        const [unlockResponse, meResponse, checkoutResponse] = await Promise.all([
            unlock(new Request("https://anon.li/api/v1/vault/unlock", { method: "POST" })),
            me(new Request("https://anon.li/api/v1/me")),
            checkout(new Request("https://anon.li/api/v1/checkout", { method: "POST" })),
        ])

        expect(unlockResponse.status).toBe(403)
        expect(meResponse.status).toBe(403)
        expect(checkoutResponse.status).toBe(403)
        expect(prisma.userSecurity.findUnique).not.toHaveBeenCalled()
        expect(prisma.user.findUnique).not.toHaveBeenCalled()
        expect(getUserBillingState).not.toHaveBeenCalled()
        expect(createCheckoutSession).not.toHaveBeenCalled()
        expect(verifyCredentialSecret).not.toHaveBeenCalled()
    })

    it("keeps personal checkout behavior available", async () => {
        const { POST } = await import("@/app/api/v1/checkout/route")
        const response = await POST(
            new Request("https://anon.li/api/v1/checkout", {
                method: "POST",
                body: JSON.stringify({ product: "drop", tier: "plus", frequency: "monthly" }),
            }),
        )

        expect(response.status).toBe(200)
        expect(prisma.subscription.findFirst).toHaveBeenCalledWith({
            where: {
                userId: "user-1",
                organizationId: null,
                // A subscription in dunning is still live at Stripe.
                OR: [
                    // Same entitlement predicate as plan resolution (grace
                    // window, null period end for manual grants).
                    {
                        status: { in: ["active", "trialing"] },
                        OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: expect.any(Date) } }],
                    },
                    {
                        provider: "stripe",
                        status: "past_due",
                        lossNotifiedAt: null,
                        updatedAt: { gt: expect.any(Date) },
                    },
                ],
            },
            select: { status: true },
        })
        expect(createCheckoutSession).toHaveBeenCalledOnce()
    })

    it("does not create a second personal subscription", async () => {
        prisma.subscription.findFirst.mockResolvedValueOnce({ id: "sub-1", status: "active" })
        const { POST } = await import("@/app/api/v1/checkout/route")

        const response = await POST(
            new Request("https://anon.li/api/v1/checkout", {
                method: "POST",
                body: JSON.stringify({ product: "drop", tier: "plus", frequency: "monthly" }),
            }),
        )

        expect(response.status).toBe(409)
        expect(getUserBillingState).not.toHaveBeenCalled()
        expect(createCheckoutSession).not.toHaveBeenCalled()
    })
})
