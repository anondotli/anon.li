/**
 * Creating a team, and accepting and canceling an invitation, through the real better-auth endpoints
 * and our real config, on an in-memory database: whether an organization hook
 * runs at all is up to the installed plugin.
 */
import { createHmac } from "node:crypto"

import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => {
    process.env.AUTH_SECRET ??= "invitation-lifecycle-test-secret-with-enough-entropy"
    return {
        // The MCP plugin registers its resource when better-auth starts.
        tables: { oauthResource: [] } as Record<string, Record<string, unknown>[]>,
        auditCreate: vi.fn(),
        trackServerEvent: vi.fn(),
    }
})

vi.mock("better-auth/adapters/prisma", async () => {
    const { memoryAdapter } = await import("better-auth/adapters/memory")
    return { prismaAdapter: () => memoryAdapter(h.tables) }
})
vi.mock("@/lib/prisma", () => ({
    prisma: {
        auditLog: { create: h.auditCreate },
        subscription: { findFirst: async () => ({ seats: 5 }) },
        organization: { findUnique: async () => ({ enforce2FA: false }) },
        invitation: { findUnique: async () => ({ organizationId: "org-1" }) },
    },
}))
vi.mock("@/lib/data/auth", () => ({
    getAuthUserState: async () => ({ banned: false, twoFactorEnabled: false }),
    getOrganizationSuspension: async () => ({ suspended: false }),
}))
vi.mock("@/lib/infra/rate-limit", () => ({ rateLimit: async () => null, isRateLimitOutage: () => false }))
vi.mock("@/lib/analytics/posthog.server", () => ({ trackServerEvent: h.trackServerEvent }))

import { auth } from "@/lib/auth/server"

const ORIGIN = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").origin
const NOW = new Date()
const LATER = new Date(NOW.getTime() + 60 * 60 * 1000)

const user = (id: string) => ({
    id,
    name: id,
    email: `${id}@example.com`,
    emailVerified: true,
    createdAt: NOW,
    updatedAt: NOW,
})
const session = (userId: string) => ({
    id: `session-${userId}`,
    token: `token-${userId}`,
    userId,
    expiresAt: LATER,
    createdAt: NOW,
    updatedAt: NOW,
})

async function post(path: string, asUser: string, body: object) {
    const { secret, authCookies } = await auth.$context
    const token = `token-${asUser}`
    const signature = createHmac("sha256", secret).update(token).digest("base64")
    return auth.handler(
        new Request(`${ORIGIN}/api/auth${path}`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                origin: ORIGIN,
                cookie: `${authCookies.sessionToken.name}=${encodeURIComponent(`${token}.${signature}`)}`,
            },
            body: JSON.stringify(body),
        }),
    )
}

const accept = () => post("/organization/accept-invitation", "newbie", { invitationId: "inv-1" })
const cancel = () => post("/organization/cancel-invitation", "owner", { invitationId: "inv-1" })
const invitationStatus = () => h.tables.invitation![0]!.status

beforeEach(() => {
    vi.clearAllMocks()
    h.auditCreate.mockResolvedValue({})
    Object.assign(h.tables, {
        user: [user("owner"), user("newbie")],
        session: [session("owner"), session("newbie")],
        organization: [{ id: "org-1", name: "Acme", slug: "acme", createdAt: NOW }],
        member: [{ id: "m-owner", organizationId: "org-1", userId: "owner", role: "owner", createdAt: NOW }],
        invitation: [
            {
                id: "inv-1",
                organizationId: "org-1",
                email: "newbie@example.com",
                role: "member",
                status: "pending",
                inviterId: "owner",
                expiresAt: LATER,
                createdAt: NOW,
            },
        ],
    })
})

describe("accepting an invitation", () => {
    it("adds the member to the audit log and counts the seat, once", async () => {
        expect((await accept()).status).toBe(200)
        expect(h.tables.member).toHaveLength(2)

        await vi.waitFor(() => expect(h.auditCreate).toHaveBeenCalled())
        expect(h.auditCreate).toHaveBeenCalledExactlyOnceWith({
            data: {
                action: "org.member.add",
                actorId: "newbie",
                targetId: "newbie",
                organizationId: "org-1",
                metadata: JSON.stringify({ role: "member" }),
            },
        })
        expect(h.trackServerEvent).toHaveBeenCalledExactlyOnceWith("newbie", "seat_added", {
            team_id: "org-1",
            role: "member",
        })
    })
})

describe("creating a team", () => {
    it("adds the creator to the audit log, but is not a seat somebody joined on", async () => {
        const response = await post("/organization/create", "newbie", { name: "Beta", slug: "beta" })
        expect(response.status).toBe(200)

        await vi.waitFor(() => expect(h.auditCreate).toHaveBeenCalled())
        expect(h.auditCreate).toHaveBeenCalledExactlyOnceWith({
            data: expect.objectContaining({ action: "org.member.add", targetId: "newbie" }),
        })
        expect(h.trackServerEvent).toHaveBeenCalledExactlyOnceWith("newbie", "team_created", {
            team_id: expect.any(String),
        })
    })
})

describe("canceling an invitation", () => {
    it("works while it is pending", async () => {
        expect((await cancel()).status).toBe(200)
        expect(invitationStatus()).toBe("canceled")
    })

    it("is refused once the person has joined", async () => {
        await accept()

        const response = await cancel()

        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({
            message: "This invitation was already accepted. Remove the member instead.",
        })
        expect(invitationStatus()).toBe("accepted")
        expect(h.tables.member).toHaveLength(2)
    })
})
