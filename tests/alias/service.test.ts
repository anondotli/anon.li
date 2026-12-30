/**
 *
 * AliasService invariants:
 * - limit pre-checks use the OWNING plan (the org's in org scope), not the
 *   acting member's personal plan, with a pooled DB count;
 * - reserved local parts (hard-coded + admin ReservedAlias table) apply only on
 *   the shared anon.li domain, not on users' own verified domains;
 * - re-routing / pausing a shared org alias is admin+, label edits are not;
 * - `active` is an idempotent set; duplicate recipient ids are deduped;
 * - a deleted shared-domain address can only be created again by its former owner;
 * - an alias taken down for abuse can't be deleted.
 */
import { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
    const tx = {
        $queryRaw: vi.fn(),
        alias: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            count: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
            deleteMany: vi.fn(),
        },
        deletedAlias: { findUnique: vi.fn(), delete: vi.fn() },
        $executeRaw: vi.fn(),
        domain: { findFirst: vi.fn() },
        aliasRecipient: { createMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
    }
    return {
        tx,
        aliasCount: vi.fn(),
        aliasFindUnique: vi.fn(),
        aliasUpdate: vi.fn(),
        reservedFindMany: vi.fn(),
        recipientFindMany: vi.fn(),
        transaction: vi.fn(),
        getAliasById: vi.fn(),
        getUserById: vi.fn(),
        getOrgLimitContext: vi.fn(),
        domainFindFirst: vi.fn(),
        reservationFindUnique: vi.fn(),
        getDefaultRecipient: vi.fn(),
        ensureDefaultRecipient: vi.fn(),
    }
})

vi.mock("@/lib/prisma", () => ({
    prisma: {
        alias: { count: mocks.aliasCount, findUnique: mocks.aliasFindUnique, update: mocks.aliasUpdate },
        reservedAlias: { findMany: mocks.reservedFindMany },
        deletedAlias: { findUnique: mocks.reservationFindUnique },
        domain: { findFirst: mocks.domainFindFirst },
        recipient: { findMany: mocks.recipientFindMany },
        $transaction: mocks.transaction,
    },
}))
vi.mock("@/lib/data/alias", () => ({
    getAliasById: mocks.getAliasById,
    getAliases: vi.fn(),
    countAliases: vi.fn(),
}))
vi.mock("@/lib/data/user", () => ({ getUserById: mocks.getUserById }))
vi.mock("@/lib/data/auth", () => ({ getOrgLimitContext: mocks.getOrgLimitContext }))
vi.mock("@/lib/data/domain", () => ({ SHARED_ALIAS_DOMAINS: new Set(["anon.li"]) }))
vi.mock("@/lib/services/recipient", () => ({
    RecipientService: { ensureDefaultRecipient: mocks.ensureDefaultRecipient },
}))
vi.mock("@/lib/data/recipient", () => ({
    getRecipientById: vi.fn(),
    getDefaultRecipient: mocks.getDefaultRecipient,
    getRecipientByScopeAndEmail: vi.fn(),
}))
// Limits are carried on the context object so tests can tell which plan was used.
vi.mock("@/lib/billing/limits", () => ({
    getPlanLimits: (ctx: { limits: unknown }) => ctx.limits,
    getEffectiveTier: () => "free",
    assertOrgPlanActive: vi.fn(),
}))

import { orgScope, personalScope } from "@/lib/auth/ownership"
import { ForbiddenError, UpgradeRequiredError, ValidationError } from "@/lib/errors"
import { AliasService, clearReservedAliasCache } from "@/lib/services/alias"

const freeUser = {
    id: "user-1",
    email: "user@example.com",
    emailVerified: true,
    banned: false,
    banAliasCreation: false,
    limits: { random: 0, custom: 0, recipientsPerAlias: 1 },
}
const orgContext = { limits: { random: 100, custom: 100, recipientsPerAlias: 5 } }
const defaultRecipient = { id: "rec-1", email: "user@example.com", verified: true }

describe("AliasService.createAlias", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        clearReservedAliasCache()
        mocks.getUserById.mockResolvedValue(freeUser)
        mocks.getOrgLimitContext.mockResolvedValue(orgContext)
        mocks.getDefaultRecipient.mockResolvedValue(defaultRecipient)
        mocks.aliasCount.mockResolvedValue(3)
        mocks.aliasFindUnique.mockResolvedValue(null)
        mocks.reservedFindMany.mockResolvedValue([])
        mocks.domainFindFirst.mockResolvedValue({ verified: true })
        mocks.reservationFindUnique.mockResolvedValue(null)
        mocks.tx.alias.findUnique.mockResolvedValue(null)
        mocks.tx.deletedAlias.findUnique.mockResolvedValue(null)
        mocks.tx.domain.findFirst.mockResolvedValue(null)
        mocks.tx.alias.count.mockResolvedValue(3)
        mocks.tx.alias.create.mockImplementation(async ({ data }) => ({ id: "alias-1", ...data }))
        mocks.transaction.mockImplementation(async (fn: (tx: typeof mocks.tx) => unknown) => fn(mocks.tx))
    })

    it("uses the org plan (not the member's free plan) for the pre-check, counted in the DB", async () => {
        const scope = orgScope("user-1", "org-1", "member")

        await expect(AliasService.createAlias(scope, { domain: "anon.li", format: "RANDOM" })).resolves.toMatchObject({
            id: "alias-1",
        })

        expect(mocks.aliasCount).toHaveBeenCalledWith({ where: { organizationId: "org-1", format: "RANDOM" } })
    })

    it("still enforces the personal plan in personal scope", async () => {
        await expect(
            AliasService.createAlias(personalScope("user-1"), { domain: "anon.li", format: "RANDOM" }),
        ).rejects.toBeInstanceOf(UpgradeRequiredError)
    })

    it("blocks hard-coded reserved local parts on the shared anon.li domain", async () => {
        const scope = orgScope("user-1", "org-1", "admin")

        await expect(
            AliasService.createAlias(scope, { domain: "anon.li", format: "CUSTOM", localPart: "admin" }),
        ).rejects.toBeInstanceOf(ValidationError)
    })

    it("blocks admin-managed ReservedAlias entries on anon.li", async () => {
        mocks.reservedFindMany.mockResolvedValue([{ alias: "acmecorp" }])
        const scope = orgScope("user-1", "org-1", "admin")

        await expect(
            AliasService.createAlias(scope, { domain: "anon.li", format: "CUSTOM", localPart: "acmecorp" }),
        ).rejects.toMatchObject({ message: expect.stringContaining("reserved") })
    })

    it("allows role addresses on the user's own verified domain", async () => {
        mocks.reservedFindMany.mockResolvedValue([{ alias: "acmecorp" }])
        const scope = orgScope("user-1", "org-1", "admin")

        await expect(
            AliasService.createAlias(scope, { domain: "acme.com", format: "CUSTOM", localPart: "admin" }),
        ).resolves.toMatchObject({ email: "admin@acme.com" })
        await expect(
            AliasService.createAlias(scope, { domain: "acme.com", format: "CUSTOM", localPart: "acmecorp" }),
        ).resolves.toMatchObject({ email: "acmecorp@acme.com" })
    })

    it("dedupes repeated recipient ids instead of failing the join-row insert", async () => {
        mocks.recipientFindMany.mockResolvedValue([{ id: "rec-a", email: "a@example.com", verified: true }])
        const scope = orgScope("user-1", "org-1", "admin")

        await AliasService.createAlias(scope, { domain: "anon.li", format: "RANDOM", recipientIds: ["rec-a", "rec-a"] })

        expect(mocks.tx.aliasRecipient.createMany).toHaveBeenCalledWith({
            data: [{ aliasId: "alias-1", recipientId: "rec-a", ordinal: 0, isPrimary: true }],
        })
    })

    it("answers 409 when a concurrent request creates the same address first", async () => {
        mocks.tx.alias.create.mockRejectedValue(
            new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
                code: "P2002",
                clientVersion: "test",
            }),
        )

        await expect(
            AliasService.createAlias(orgScope("user-1", "org-1", "admin"), {
                domain: "anon.li",
                format: "CUSTOM",
                localPart: "shop",
            }),
        ).rejects.toMatchObject({ statusCode: 409, message: "Alias already taken on this domain" })
    })

    it("retries when a concurrent transaction aborts this one", async () => {
        mocks.transaction.mockRejectedValueOnce(
            new Prisma.PrismaClientKnownRequestError("Write conflict", { code: "P2034", clientVersion: "test" }),
        )

        await expect(
            AliasService.createAlias(orgScope("user-1", "org-1", "admin"), { domain: "anon.li", format: "RANDOM" }),
        ).resolves.toMatchObject({ id: "alias-1" })
        expect(mocks.transaction).toHaveBeenCalledTimes(2)
    })

    it("locks the org row without writing it while creating a labelled team alias", async () => {
        mocks.tx.$queryRaw.mockResolvedValue([{ orgKeyGeneration: 3 }])

        await AliasService.createAlias(orgScope("user-1", "org-1", "member"), {
            domain: "anon.li",
            format: "RANDOM",
            encryptedLabel: "ct",
            orgKeyGeneration: 3,
        })

        const sql = (mocks.tx.$queryRaw.mock.calls[0]![0] as TemplateStringsArray).join("?")
        expect(sql).toContain("FOR UPDATE")
        expect(sql).not.toContain('UPDATE "organizations"')
    })

    describe("deleted shared-domain addresses", () => {
        const create = (scope: ReturnType<typeof personalScope>) =>
            AliasService.createAlias(scope, { domain: "anon.li", format: "CUSTOM", localPart: "shop" })

        beforeEach(() => {
            mocks.getUserById.mockResolvedValue({ ...freeUser, limits: orgContext.limits })
        })

        it("refuses an address another account deleted", async () => {
            mocks.tx.deletedAlias.findUnique.mockResolvedValue({
                formerUserId: "someone-else",
                formerOrganizationId: null,
            })

            await expect(create(personalScope("user-1"))).rejects.toMatchObject({
                statusCode: 409,
                message: "Alias already taken on this domain",
            })
            expect(mocks.tx.alias.create).not.toHaveBeenCalled()
            expect(mocks.tx.deletedAlias.delete).not.toHaveBeenCalled()
        })

        it("lets the former owner create it again and clears the reservation", async () => {
            mocks.tx.deletedAlias.findUnique.mockResolvedValue({ formerUserId: "user-1", formerOrganizationId: null })

            await expect(create(personalScope("user-1"))).resolves.toMatchObject({ email: "shop@anon.li" })
            expect(mocks.tx.deletedAlias.delete).toHaveBeenCalledTimes(1)
        })

        it("never generates a reserved random address", async () => {
            mocks.reservationFindUnique.mockResolvedValueOnce({ formerUserId: "someone-else" })

            await AliasService.createAlias(personalScope("user-1"), { domain: "anon.li", format: "RANDOM" })

            const [first, second] = mocks.reservationFindUnique.mock.calls.map(([query]) => query.where.addressHash)
            expect(second).toBeDefined()
            expect(second).not.toBe(first)
            // The transaction checks the address that was kept, not the reserved one.
            expect(mocks.tx.deletedAlias.findUnique).toHaveBeenCalledWith({ where: { addressHash: second } })
        })

        it("does not look for reservations on a custom domain", async () => {
            await AliasService.createAlias(personalScope("user-1"), {
                domain: "acme.com",
                format: "CUSTOM",
                localPart: "shop",
            })

            expect(mocks.tx.deletedAlias.findUnique).not.toHaveBeenCalled()
        })
    })

    describe("an account without a default recipient", () => {
        const create = (scope: Parameters<typeof AliasService.createAlias>[0]) =>
            AliasService.createAlias(scope, { domain: "anon.li", format: "RANDOM" })

        beforeEach(() => {
            mocks.getUserById.mockResolvedValue({ ...freeUser, limits: orgContext.limits })
            mocks.getDefaultRecipient.mockResolvedValue(null)
            mocks.ensureDefaultRecipient.mockResolvedValue(defaultRecipient)
        })

        it("forwards to the account address, which becomes the default recipient", async () => {
            await expect(create(personalScope("user-1"))).resolves.toMatchObject({ recipientId: "rec-1" })
            expect(mocks.ensureDefaultRecipient).toHaveBeenCalledWith("user-1", "user@example.com")
        })

        it("never forwards to an unverified default recipient", async () => {
            const unverified = { id: "rec-2", email: "other@example.com", verified: false }
            mocks.getDefaultRecipient.mockResolvedValue(unverified)
            mocks.ensureDefaultRecipient.mockResolvedValue(unverified)

            await expect(create(personalScope("user-1"))).rejects.toBeInstanceOf(ValidationError)
            expect(mocks.tx.alias.create).not.toHaveBeenCalled()
        })

        it("does not use an account address that was never verified", async () => {
            mocks.getUserById.mockResolvedValue({ ...freeUser, emailVerified: false, limits: orgContext.limits })

            await expect(create(personalScope("user-1"))).rejects.toBeInstanceOf(ValidationError)
            expect(mocks.ensureDefaultRecipient).not.toHaveBeenCalled()
        })

        it("does not use a member's own address for a team alias", async () => {
            await expect(create(orgScope("user-1", "org-1", "admin"))).rejects.toBeInstanceOf(ValidationError)
            expect(mocks.ensureDefaultRecipient).not.toHaveBeenCalled()
        })
    })

    describe("an address the previous owner of a custom domain used", () => {
        const leftover = {
            id: "old-alias",
            email: "shop@acme.com",
            domain: "acme.com",
            userId: "old-owner",
            organizationId: null,
            takenDownAt: null,
        }
        const create = (domain = "acme.com") =>
            AliasService.createAlias(orgScope("user-1", "org-1", "admin"), {
                domain,
                format: "CUSTOM",
                localPart: "shop",
            })

        beforeEach(() => {
            mocks.tx.alias.findUnique.mockResolvedValue(leftover)
            mocks.tx.domain.findFirst.mockResolvedValue({ id: "domain-1" })
        })

        it("is replaced for the new, verified owner", async () => {
            await expect(create()).resolves.toMatchObject({ email: "shop@acme.com" })

            expect(mocks.tx.domain.findFirst).toHaveBeenCalledWith({
                where: { domain: "acme.com", verified: true, organizationId: "org-1" },
                select: { id: true },
            })
            expect(mocks.tx.alias.delete).toHaveBeenCalledWith({ where: { id: "old-alias" } })
        })

        it.each([
            ["it is the caller's own alias", { userId: "user-1", organizationId: "org-1" }],
            ["it was taken down for abuse", { takenDownAt: new Date() }],
        ])("stays taken when %s", async (_reason, overrides) => {
            mocks.tx.alias.findUnique.mockResolvedValue({ ...leftover, ...overrides })

            await expect(create()).rejects.toMatchObject({ statusCode: 409 })
            expect(mocks.tx.alias.delete).not.toHaveBeenCalled()
        })

        it("stays taken when the caller's claim is no longer verified", async () => {
            mocks.tx.domain.findFirst.mockResolvedValue(null)

            await expect(create()).rejects.toMatchObject({ statusCode: 409 })
            expect(mocks.tx.alias.delete).not.toHaveBeenCalled()
        })

        it("never replaces another account's alias on a shared domain", async () => {
            mocks.tx.alias.findUnique.mockResolvedValue({ ...leftover, email: "shop@anon.li", domain: "anon.li" })

            await expect(create("anon.li")).rejects.toMatchObject({ statusCode: 409 })
            expect(mocks.tx.alias.delete).not.toHaveBeenCalled()
        })
    })
})

describe("AliasService.deleteAlias", () => {
    const owner = personalScope("user-1")
    const alias = { id: "alias-1", userId: "user-1", organizationId: null, takenDownAt: null }

    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getAliasById.mockResolvedValue(alias)
        mocks.tx.alias.findMany.mockResolvedValue([
            { email: "shop@anon.li", userId: "user-1", organizationId: null, takenDownAt: null },
        ])
        mocks.tx.alias.deleteMany.mockResolvedValue({ count: 1 })
        mocks.transaction.mockImplementation(async (fn: (tx: typeof mocks.tx) => unknown) => fn(mocks.tx))
    })

    it("reserves the address before deleting the alias, in one transaction", async () => {
        await AliasService.deleteAlias(owner, "alias-1")

        expect(mocks.transaction).toHaveBeenCalledTimes(1)
        expect(mocks.tx.$executeRaw).toHaveBeenCalledWith(expect.anything(), [expect.any(String)], ["user-1"], [null])
        expect(mocks.tx.alias.deleteMany).toHaveBeenCalledWith({
            where: { id: "alias-1", userId: "user-1", organizationId: null, takenDownAt: null },
        })
        expect(mocks.tx.alias.findMany.mock.invocationCallOrder[0]).toBeLessThan(
            mocks.tx.alias.deleteMany.mock.invocationCallOrder[0]!,
        )
    })

    it("refuses to delete an alias taken down for abuse", async () => {
        mocks.getAliasById.mockResolvedValue({ ...alias, takenDownAt: new Date() })

        await expect(AliasService.deleteAlias(owner, "alias-1")).rejects.toBeInstanceOf(ForbiddenError)
        expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it("refuses when the takedown lands between the check and the delete", async () => {
        mocks.tx.alias.findMany.mockResolvedValue([])
        mocks.tx.alias.deleteMany.mockResolvedValue({ count: 0 })
        mocks.tx.alias.findUnique.mockResolvedValue({ id: "alias-1" })

        await expect(AliasService.deleteAlias(owner, "alias-1")).rejects.toBeInstanceOf(ForbiddenError)
    })

    it("treats an alias another request already deleted as deleted", async () => {
        mocks.tx.alias.findMany.mockResolvedValue([])
        mocks.tx.alias.deleteMany.mockResolvedValue({ count: 0 })
        mocks.tx.alias.findUnique.mockResolvedValue(null)

        await expect(AliasService.deleteAlias(owner, "alias-1")).resolves.toBeUndefined()
    })
})

describe("AliasService.updateAlias", () => {
    const orgAlias = { id: "alias-1", userId: "admin-1", organizationId: "org-1", active: true }
    const member = orgScope("member-1", "org-1", "member")
    const admin = orgScope("admin-1", "org-1", "admin")

    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getAliasById.mockResolvedValue(orgAlias)
        mocks.getOrgLimitContext.mockResolvedValue(orgContext)
        mocks.aliasUpdate.mockResolvedValue(orgAlias)
        mocks.recipientFindMany.mockResolvedValue([{ id: "rec-b", email: "b@example.com", verified: true }])
        mocks.tx.alias.update.mockResolvedValue(orgAlias)
        mocks.tx.$queryRaw.mockResolvedValue([{ orgKeyGeneration: 3 }])
        mocks.transaction.mockImplementation(async (fn: (tx: typeof mocks.tx) => unknown) => fn(mocks.tx))
    })

    it("forbids a member from repointing a shared org alias", async () => {
        await expect(AliasService.updateAlias(member, "alias-1", { recipientIds: ["rec-b"] })).rejects.toBeInstanceOf(
            ForbiddenError,
        )
        await expect(AliasService.updateAlias(member, "alias-1", { recipientId: "rec-b" })).rejects.toBeInstanceOf(
            ForbiddenError,
        )
        await expect(
            AliasService.updateAlias(member, "alias-1", { recipientEmail: "b@example.com" }),
        ).rejects.toBeInstanceOf(ForbiddenError)
        expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it("forbids a member from pausing a shared org alias", async () => {
        await expect(AliasService.updateAlias(member, "alias-1", { active: false })).rejects.toBeInstanceOf(
            ForbiddenError,
        )
        expect(mocks.aliasUpdate).not.toHaveBeenCalled()
    })

    it("still lets a member edit encrypted label/note metadata (with the current team key generation)", async () => {
        await AliasService.updateAlias(member, "alias-1", {
            encryptedLabel: "ct",
            clearLegacyLabel: true,
            orgKeyGeneration: 3,
        })

        expect(mocks.tx.alias.update).toHaveBeenCalledWith({
            where: { id: "alias-1" },
            data: { encryptedLabel: "ct", legacyLabel: null },
        })
    })

    it("writes the org row, so a waiting key rotation fails, and rejects a stale team key generation", async () => {
        await expect(
            AliasService.updateAlias(member, "alias-1", { encryptedLabel: "ct", orgKeyGeneration: 2 }),
        ).rejects.toMatchObject({
            statusCode: 409,
            code: "ORG_KEY_GENERATION_MISMATCH",
            message: "Team encryption key changed — please retry",
        })
        const sql = (mocks.tx.$queryRaw.mock.calls[0]![0] as TemplateStringsArray).join("?")
        // A SELECT ... FOR UPDATE only delays a rotation, whose snapshot would
        // then miss the label written here.
        expect(sql).toContain('UPDATE "organizations"')
        expect(mocks.tx.alias.update).not.toHaveBeenCalled()
    })

    it("rejects org ciphertext without a team key generation", async () => {
        await expect(AliasService.updateAlias(member, "alias-1", { encryptedNote: "ct" })).rejects.toMatchObject({
            code: "ORG_KEY_GENERATION_MISMATCH",
        })
    })

    it("does not require a generation to clear org metadata", async () => {
        await AliasService.updateAlias(member, "alias-1", { encryptedLabel: null, clearLegacyLabel: true })

        expect(mocks.tx.$queryRaw).not.toHaveBeenCalled()
        expect(mocks.aliasUpdate).toHaveBeenCalledWith({
            where: { id: "alias-1" },
            data: { encryptedLabel: null, legacyLabel: null },
        })
    })

    it("does not check generations for personal aliases", async () => {
        mocks.getAliasById.mockResolvedValue({ ...orgAlias, userId: "user-1", organizationId: null })

        await AliasService.updateAlias(personalScope("user-1"), "alias-1", { encryptedLabel: "ct" })

        expect(mocks.tx.$queryRaw).not.toHaveBeenCalled()
        expect(mocks.aliasUpdate).toHaveBeenCalled()
    })

    it("sets active to the requested value (no read-then-toggle)", async () => {
        await AliasService.updateAlias(admin, "alias-1", { active: false })

        expect(mocks.aliasUpdate).toHaveBeenCalledWith({
            where: { id: "alias-1" },
            data: { active: false },
        })
    })

    it("treats an unchanged active value as a no-op, so members can resend it with label edits", async () => {
        // orgAlias.active is already true: a full-object PATCH must not 403.
        await AliasService.updateAlias(member, "alias-1", { active: true, encryptedLabel: "ct", orgKeyGeneration: 3 })

        expect(mocks.tx.alias.update).toHaveBeenCalledWith({
            where: { id: "alias-1" },
            data: { encryptedLabel: "ct" },
        })
    })

    it("applies active atomically with a recipient change, after recipient validation", async () => {
        await AliasService.updateAlias(admin, "alias-1", { recipientIds: ["rec-b"], active: false })

        expect(mocks.tx.alias.update).toHaveBeenCalledWith({
            where: { id: "alias-1" },
            data: expect.objectContaining({ recipientId: "rec-b", active: false }),
        })
        expect(mocks.aliasUpdate).not.toHaveBeenCalled()
    })

    it("does not change active when recipient validation fails", async () => {
        mocks.recipientFindMany.mockResolvedValue([])

        await expect(
            AliasService.updateAlias(admin, "alias-1", { recipientIds: ["missing"], active: false }),
        ).rejects.toMatchObject({ name: "NotFoundError" })
        expect(mocks.aliasUpdate).not.toHaveBeenCalled()
        expect(mocks.tx.alias.update).not.toHaveBeenCalled()
    })

    it("dedupes repeated recipient ids", async () => {
        await AliasService.updateAlias(admin, "alias-1", { recipientIds: ["rec-b", "rec-b"] })

        expect(mocks.tx.aliasRecipient.createMany).toHaveBeenCalledWith({
            data: [{ aliasId: "alias-1", recipientId: "rec-b", ordinal: 0, isPrimary: true }],
        })
    })
})

describe("AliasService takedown lock", () => {
    const owner = personalScope("user-1")
    const takenDown = { id: "alias-1", userId: "user-1", organizationId: null, active: false, takenDownAt: new Date() }

    beforeEach(() => {
        vi.clearAllMocks()
        mocks.aliasUpdate.mockResolvedValue({ ...takenDown, active: true })
    })

    it("refuses to toggle a taken-down alias back on", async () => {
        mocks.getAliasById.mockResolvedValue(takenDown)

        await expect(AliasService.toggleAlias(owner, "alias-1")).rejects.toMatchObject({
            name: "ForbiddenError",
            message: expect.stringContaining("disabled by anon.li"),
        })
        expect(mocks.aliasUpdate).not.toHaveBeenCalled()
    })

    it("re-enables with a conditional write so a concurrent takedown wins", async () => {
        mocks.getAliasById.mockResolvedValue({ ...takenDown, takenDownAt: null })

        await AliasService.toggleAlias(owner, "alias-1")

        expect(mocks.aliasUpdate).toHaveBeenCalledWith({
            where: { id: "alias-1", takenDownAt: null },
            data: { active: true },
        })
    })

    it("maps a lost race (P2025 on the conditional write) to ForbiddenError", async () => {
        mocks.getAliasById.mockResolvedValue({ ...takenDown, takenDownAt: null })
        mocks.aliasUpdate.mockRejectedValue(
            new Prisma.PrismaClientKnownRequestError("Record not found", { code: "P2025", clientVersion: "test" }),
        )

        await expect(AliasService.toggleAlias(owner, "alias-1")).rejects.toBeInstanceOf(ForbiddenError)
    })

    it("still allows pausing (toggle off) without the takedown condition", async () => {
        mocks.getAliasById.mockResolvedValue({ ...takenDown, active: true, takenDownAt: null })

        await AliasService.toggleAlias(owner, "alias-1")

        expect(mocks.aliasUpdate).toHaveBeenCalledWith({ where: { id: "alias-1" }, data: { active: false } })
    })

    it("refuses updateAlias active:true on a taken-down alias", async () => {
        mocks.getAliasById.mockResolvedValue(takenDown)

        await expect(AliasService.updateAlias(owner, "alias-1", { active: true })).rejects.toBeInstanceOf(
            ForbiddenError,
        )
        expect(mocks.aliasUpdate).not.toHaveBeenCalled()
    })

    it("guards updateAlias re-enable with takenDownAt: null in the write", async () => {
        mocks.getAliasById.mockResolvedValue({ ...takenDown, takenDownAt: null })

        await AliasService.updateAlias(owner, "alias-1", { active: true })

        expect(mocks.aliasUpdate).toHaveBeenCalledWith({
            where: { id: "alias-1", takenDownAt: null },
            data: { active: true },
        })
    })
})
