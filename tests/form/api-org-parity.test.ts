import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
    context: {
        userId: "user-1",
        organizationId: null as string | null,
        orgRole: null as "member" | "admin" | "owner" | null,
    },
    prisma: { userSecurity: { findUnique: vi.fn() } },
    listForms: vi.fn(),
    createForm: vi.fn(),
    countCurrentMonthSubmissions: vi.fn(),
    getFormOwnerEntitlements: vi.fn(),
}))

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => h.context),
)
vi.mock("@/lib/prisma", () => ({ prisma: h.prisma }))
vi.mock("@/lib/services/form/service", () => ({
    FormService: {
        listForms: h.listForms,
        createForm: h.createForm,
        countCurrentMonthSubmissions: h.countCurrentMonthSubmissions,
    },
}))
vi.mock("@/lib/services/form/entitlements", () => ({ getFormOwnerEntitlements: h.getFormOwnerEntitlements }))

const { context, prisma, listForms, createForm, countCurrentMonthSubmissions, getFormOwnerEntitlements } = h

const VAULT_ID = "cmau000000000000000000001"

function usePersonalScope() {
    context.organizationId = null
    context.orgRole = null
}

function useOrgScope() {
    context.organizationId = "org-1"
    context.orgRole = "member"
}

function createRequest(overrides: Record<string, unknown> = {}) {
    return new Request("https://anon.li/api/v1/form", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            title: "Secure intake",
            schema: { version: 1, title: "Secure intake", fields: [] },
            public_key: "A".repeat(87),
            wrapped_private_key: "A".repeat(32),
            vault_generation: 4,
            vault_id: VAULT_ID,
            ...overrides,
        }),
    })
}

beforeEach(() => {
    vi.clearAllMocks()
    context.userId = "user-1"
    usePersonalScope()

    prisma.userSecurity.findUnique.mockResolvedValue({ id: VAULT_ID, vaultGeneration: 4 })
    listForms.mockResolvedValue({ forms: [], total: 0 })
    countCurrentMonthSubmissions.mockResolvedValue(321)
    createForm.mockResolvedValue({
        id: "form12345678",
        title: "Secure intake",
        publicKey: "A".repeat(87),
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
    })
    getFormOwnerEntitlements.mockResolvedValue({
        limits: { forms: 30, submissionsPerMonth: 10_000, retentionDays: 365 },
        tiers: { form: "pro", drop: "pro" },
        subscribed: true,
    })
})

describe("v1 Form organization parity", () => {
    it("returns limits for the active organization scope when listing forms", async () => {
        useOrgScope()
        const { GET } = await import("@/app/api/v1/form/route")

        const response = await GET(new Request("https://anon.li/api/v1/form"))
        const body = await response.json()

        expect(response.status).toBe(200)
        expect(listForms).toHaveBeenCalledWith(
            { userId: "user-1", organizationId: "org-1", role: "member" },
            { limit: 50, offset: 0, includeDeleted: false },
        )
        expect(getFormOwnerEntitlements).toHaveBeenCalledWith({
            userId: "user-1",
            organizationId: "org-1",
            role: "member",
        })
        expect(countCurrentMonthSubmissions).toHaveBeenCalledWith({
            userId: "user-1",
            organizationId: "org-1",
            role: "member",
        })
        expect(body.meta.plan).toEqual({
            forms_limit: 30,
            submissions_per_month: 10_000,
            submissions_used_current_month: 321,
            retention_days: 365,
        })
    })

    it("requires the wrapping generation for an organization form", async () => {
        useOrgScope()
        const { POST } = await import("@/app/api/v1/form/route")

        const response = await POST(createRequest())

        expect(response.status).toBe(400)
        expect((await response.json()).error.details).toEqual([
            { field: "org_key_generation", message: "Required for a team form" },
        ])
        expect(prisma.userSecurity.findUnique).not.toHaveBeenCalled()
        expect(createForm).not.toHaveBeenCalled()
    })

    it("passes the organization wrapping generation without reading personal vault identity", async () => {
        useOrgScope()
        const { POST } = await import("@/app/api/v1/form/route")

        const response = await POST(createRequest({ org_key_generation: 7 }))

        expect(response.status).toBe(201)
        expect(prisma.userSecurity.findUnique).not.toHaveBeenCalled()
        expect(createForm).toHaveBeenCalledWith(
            { userId: "user-1", organizationId: "org-1", role: "member" },
            expect.objectContaining({ orgKeyGeneration: 7 }),
        )
    })

    it("retains personal vault identity validation for personal forms", async () => {
        const { POST } = await import("@/app/api/v1/form/route")

        const response = await POST(createRequest())

        expect(response.status).toBe(201)
        expect(prisma.userSecurity.findUnique).toHaveBeenCalledWith({
            where: { userId: "user-1" },
            select: { id: true, vaultGeneration: true },
        })
        expect(createForm).toHaveBeenCalledWith(
            { userId: "user-1", organizationId: null, role: null },
            expect.not.objectContaining({ vaultId: expect.anything() }),
        )
    })

    it("refuses a personal form wrapped to a stale vault generation", async () => {
        const { POST } = await import("@/app/api/v1/form/route")

        const response = await POST(createRequest({ vault_generation: 3 }))

        expect(response.status).toBe(409)
        expect((await response.json()).error).toEqual({ message: "Vault generation mismatch", code: "CONFLICT" })
        expect(createForm).not.toHaveBeenCalled()
    })
})
