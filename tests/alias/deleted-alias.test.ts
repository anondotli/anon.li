import type { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { orgScope, personalScope } from "@/lib/auth/ownership"
import { releaseReservedAddress, reserveDeletedAliases } from "@/lib/services/deleted-alias"

const db = {
    alias: { findMany: vi.fn() },
    deletedAlias: { findUnique: vi.fn(), delete: vi.fn() },
    $executeRaw: vi.fn(),
}
const tx = db as unknown as Prisma.TransactionClient

const deleted = (overrides: Record<string, unknown> = {}) => ({
    email: "shop@anon.li",
    userId: "user-1",
    organizationId: null,
    takenDownAt: null,
    ...overrides,
})

/** The rows written by the last INSERT, whose columns are passed as arrays. */
function written() {
    const [, hashes, userIds, organizationIds] = db.$executeRaw.mock.lastCall! as [unknown, ...string[][]]
    return hashes!.map((addressHash, i) => ({
        addressHash,
        formerUserId: userIds![i],
        formerOrganizationId: organizationIds![i],
    }))
}

async function reserve(alias: ReturnType<typeof deleted>) {
    db.alias.findMany.mockResolvedValue([alias])
    await reserveDeletedAliases(tx, { id: "alias-1" })
    return written()[0]!
}

describe("reserveDeletedAliases", () => {
    beforeEach(() => vi.clearAllMocks())

    it("stores a keyed hash of the address, never the address", async () => {
        const reservation = await reserve(deleted())

        expect(reservation).toEqual({
            addressHash: expect.stringMatching(/^[0-9a-f]{64}$/),
            formerUserId: "user-1",
            formerOrganizationId: null,
        })
        expect(JSON.stringify(db.$executeRaw.mock.calls)).not.toContain("shop")
    })

    it("writes any number of addresses in one statement, each once", async () => {
        db.alias.findMany.mockResolvedValue([
            deleted(),
            // Differs in case only, and a statement can't write a row twice.
            deleted({ email: "Shop@anon.li" }),
            deleted({ email: "news@anon.li", organizationId: "org-1" }),
        ])

        await reserveDeletedAliases(tx, { userId: "user-1" })

        expect(db.$executeRaw).toHaveBeenCalledTimes(1)
        expect(written().map((row) => [row.formerUserId, row.formerOrganizationId])).toEqual([
            ["user-1", null],
            [null, "org-1"],
        ])
    })

    it("only covers the shared domains", async () => {
        db.alias.findMany.mockResolvedValue([])

        await reserveDeletedAliases(tx, { userId: "user-1" })

        const [own, shared] = db.alias.findMany.mock.lastCall![0].where.AND
        expect(own).toEqual({ userId: "user-1" })
        expect(shared.domain.in).toContain("anon.li")
        expect(db.$executeRaw).not.toHaveBeenCalled()
    })

    it("reserves a team's address for the team, not for the member who created it", async () => {
        await expect(reserve(deleted({ organizationId: "org-1" }))).resolves.toMatchObject({
            formerUserId: null,
            formerOrganizationId: "org-1",
        })
    })

    it("reserves an address taken down for abuse for nobody", async () => {
        await expect(reserve(deleted({ takenDownAt: new Date() }))).resolves.toMatchObject({
            formerUserId: null,
            formerOrganizationId: null,
        })
    })
})

describe("releaseReservedAddress", () => {
    beforeEach(() => vi.clearAllMocks())

    const member = orgScope("user-1", "org-1", "member")

    it("finds the reservation made for the same address, whatever its case", async () => {
        const { addressHash } = await reserve(deleted())
        db.deletedAlias.findUnique.mockResolvedValue(null)

        await expect(releaseReservedAddress(tx, personalScope("user-1"), "Shop@Anon.li")).resolves.toBe(true)
        expect(db.deletedAlias.findUnique).toHaveBeenCalledWith({ where: { addressHash } })
        expect(db.deletedAlias.delete).not.toHaveBeenCalled()
    })

    it.each([
        ["the person who deleted it", personalScope("user-1"), { formerUserId: "user-1", formerOrganizationId: null }],
        ["any member of the team that deleted it", member, { formerUserId: null, formerOrganizationId: "org-1" }],
    ])("gives the address back to %s", async (_who, scope, owner) => {
        db.deletedAlias.findUnique.mockResolvedValue(owner)

        await expect(releaseReservedAddress(tx, scope, "shop@anon.li")).resolves.toBe(true)
        expect(db.deletedAlias.delete).toHaveBeenCalledTimes(1)
    })

    it.each([
        ["another person", personalScope("user-1"), { formerUserId: "user-2", formerOrganizationId: null }],
        ["another team", member, { formerUserId: null, formerOrganizationId: "org-2" }],
        [
            "a member acting for themselves",
            personalScope("user-1"),
            { formerUserId: null, formerOrganizationId: "org-1" },
        ],
        ["everyone once the former owner is gone", member, { formerUserId: null, formerOrganizationId: null }],
    ])("keeps it from %s", async (_who, scope, owner) => {
        db.deletedAlias.findUnique.mockResolvedValue(owner)

        await expect(releaseReservedAddress(tx, scope, "shop@anon.li")).resolves.toBe(false)
        expect(db.deletedAlias.delete).not.toHaveBeenCalled()
    })
})
