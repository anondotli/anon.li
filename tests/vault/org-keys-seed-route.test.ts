/**
 *
 * Server contract for the org-key SEED endpoint (app/api/vault/org-keys/seed):
 * owner/admin gating, and SINGLE-WINNER seeding — the conditional generation
 * bump means a concurrent second seeder loses with a 409 instead of
 * establishing a second, conflicting org vault key (split-brain). A team whose
 * current key nobody holds can be seeded again.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { getVaultSession, enforceVaultRequestGuards, audit, prisma } = vi.hoisted(() => ({
    getVaultSession: vi.fn(),
    enforceVaultRequestGuards: vi.fn(),
    audit: vi.fn(),
    prisma: {
        member: { findUnique: vi.fn() },
        // findUnique: the org vault policy (enforce2FA / suspension) and current generation.
        organization: { updateMany: vi.fn(), findUnique: vi.fn() },
        organizationMemberKey: { upsert: vi.fn(), findFirst: vi.fn() },
        $transaction: vi.fn(),
    },
}))

vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/vault/server", () => ({ getVaultSession }))
vi.mock("@/lib/vault/http", () => ({ enforceVaultRequestGuards }))
vi.mock("@/lib/vault/api", () => ({ logVaultError: vi.fn(), logVaultWarn: vi.fn() }))
vi.mock("@/lib/services/audit", () => ({ audit }))
vi.mock("@prisma/client", () => ({
    Prisma: {
        PrismaClientKnownRequestError: class extends Error {
            code = ""
        },
    },
}))

import { POST } from "@/app/api/vault/org-keys/seed/route"

const ORG = "org-1"
const body = { organizationId: ORG, wrappedOrgVaultKey: "sealed-blob" }
const postReq = (b: unknown) =>
    new Request("https://x/api/vault/org-keys/seed", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(b),
    })

// Run the transaction callback against a tx that proxies to the mocked prisma.
function runTx(impl: (tx: typeof prisma) => Promise<unknown>) {
    return impl(prisma)
}

const teamAtGeneration = (orgKeyGeneration: number) =>
    prisma.organization.findUnique.mockResolvedValue({ orgKeyGeneration, enforce2FA: false, suspendedAt: null })

beforeEach(() => {
    vi.clearAllMocks()
    enforceVaultRequestGuards.mockResolvedValue(null)
    getVaultSession.mockResolvedValue({ user: { id: "owner-1" } })
    prisma.member.findUnique.mockResolvedValue({ role: "owner" })
    prisma.$transaction.mockImplementation(runTx)
    prisma.organizationMemberKey.upsert.mockResolvedValue({})
    // Default: no key distributed yet -> genuine unseeded seed path.
    teamAtGeneration(0)
    prisma.organizationMemberKey.findFirst.mockReset().mockResolvedValue(null)
})

describe("POST /api/vault/org-keys/seed", () => {
    it("401 when unauthenticated", async () => {
        getVaultSession.mockResolvedValue(null)
        expect((await POST(postReq(body))).status).toBe(401)
    })

    it("403 when the caller is only a member", async () => {
        prisma.member.findUnique.mockResolvedValue({ role: "member" })
        expect((await POST(postReq(body))).status).toBe(403)
    })

    it("seeds at generation 1 when the org is unseeded (winner)", async () => {
        prisma.organization.updateMany.mockResolvedValue({ count: 1 }) // 0 -> 1 won
        const res = await POST(postReq(body))
        expect(res.status).toBe(200)
        expect(prisma.organization.updateMany).toHaveBeenCalledWith({
            where: { id: ORG, orgKeyGeneration: 0 },
            data: { orgKeyGeneration: 1 },
        })
        expect(prisma.organizationMemberKey.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                create: {
                    organizationId: ORG,
                    userId: "owner-1",
                    wrappedOrgVaultKey: "sealed-blob",
                    orgKeyGeneration: 1,
                },
            }),
        )
        expect((await res.json()).data).toEqual({ organizationId: ORG, orgKeyGeneration: 1 })
    })

    it("seeds the next generation when nobody holds the current key any more", async () => {
        teamAtGeneration(3)
        prisma.organization.updateMany.mockResolvedValue({ count: 1 })

        const res = await POST(postReq(body))

        expect(res.status).toBe(200)
        expect((await res.json()).data).toEqual({ organizationId: ORG, orgKeyGeneration: 4 })
        expect(prisma.organization.updateMany).toHaveBeenCalledWith({
            where: { id: ORG, orgKeyGeneration: 3 },
            data: { orgKeyGeneration: 4 },
        })
        expect(prisma.organizationMemberKey.upsert).toHaveBeenCalledWith({
            where: { organizationId_userId: { organizationId: ORG, userId: "owner-1" } },
            create: {
                organizationId: ORG,
                userId: "owner-1",
                wrappedOrgVaultKey: "sealed-blob",
                orgKeyGeneration: 4,
            },
            update: { wrappedOrgVaultKey: "sealed-blob", orgKeyGeneration: 4 },
        })
        expect(audit).toHaveBeenCalledWith(
            expect.objectContaining({ metadata: { orgKeyGeneration: 4, seed: true, reseed: true } }),
        )
    })

    it("re-seeds past a grant left over from an older generation", async () => {
        teamAtGeneration(2)
        prisma.organizationMemberKey.findFirst.mockResolvedValueOnce({ orgKeyGeneration: 1 })
        prisma.organization.updateMany.mockResolvedValue({ count: 1 })

        const res = await POST(postReq(body))

        expect(res.status).toBe(200)
        expect((await res.json()).data.orgKeyGeneration).toBe(3)
    })

    it("409 when a holder of the current key appears before the generation is locked", async () => {
        teamAtGeneration(2)
        // Stale first read (a rotation is committing), current grant inside the transaction.
        prisma.organizationMemberKey.findFirst
            .mockResolvedValueOnce({ orgKeyGeneration: 1 })
            .mockResolvedValueOnce({ id: "grant-1" })
        prisma.organization.updateMany.mockResolvedValue({ count: 1 })

        const res = await POST(postReq(body))

        expect(res.status).toBe(409)
        expect(prisma.organizationMemberKey.upsert).not.toHaveBeenCalled()
        expect(audit).not.toHaveBeenCalled()
    })

    it("409 single-winner: a concurrent second seeder loses (already seeded)", async () => {
        prisma.organization.updateMany.mockResolvedValue({ count: 0 }) // someone else already bumped 0 -> 1
        const res = await POST(postReq(body))
        expect(res.status).toBe(409)
        expect(prisma.organizationMemberKey.upsert).not.toHaveBeenCalled()
    })

    it("409 + no new key when keys already exist (never mints a second org vault key)", async () => {
        teamAtGeneration(1)
        prisma.organizationMemberKey.findFirst.mockResolvedValue({ orgKeyGeneration: 1 })
        prisma.organization.updateMany.mockResolvedValue({ count: 0 }) // org already at gen 1, nothing to repair
        const res = await POST(postReq(body))
        expect(res.status).toBe(409)
        expect(prisma.$transaction).not.toHaveBeenCalled()
        expect(prisma.organizationMemberKey.upsert).not.toHaveBeenCalled()
    })

    it("self-heals a lagging org generation: keys at gen N but org at 0 -> repairs to N and 409s", async () => {
        // The inconsistent state behind the seed/409 loop: distributed keys at
        // gen 1 while organizations.org_key_generation is still 0.
        prisma.organizationMemberKey.findFirst.mockResolvedValue({ orgKeyGeneration: 1 })
        prisma.organization.updateMany.mockResolvedValue({ count: 1 })
        const res = await POST(postReq(body))
        expect(res.status).toBe(409)
        // Generation raised up to the highest distributed key, never lowered.
        expect(prisma.organization.updateMany).toHaveBeenCalledWith({
            where: { id: ORG, orgKeyGeneration: { lt: 1 } },
            data: { orgKeyGeneration: 1 },
        })
        // Crucially: no second key minted, no single-winner transaction run.
        expect(prisma.$transaction).not.toHaveBeenCalled()
        expect(prisma.organizationMemberKey.upsert).not.toHaveBeenCalled()
    })
})
