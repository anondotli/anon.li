/**
 *
 * Recipient listing, verification, deletion and the account's default recipient.
 */
import { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
    transaction: vi.fn(),
}))

vi.mock("@/lib/prisma", () => {
    const prisma = { recipient: mocks, $transaction: mocks.transaction }
    return { prisma }
})
vi.mock("@/lib/data/user", () => ({ getUserById: vi.fn() }))
vi.mock("@/lib/data/auth", () => ({ getOrgLimitContext: vi.fn() }))

import { personalScope } from "@/lib/auth/ownership"
import { getRecipientsWithAliasCount, getVerifiedRecipients } from "@/lib/data/recipient"
import { ValidationError } from "@/lib/errors"
import { RecipientService } from "@/lib/services/recipient"

const scope = personalScope("user-1")
const recipient = {
    id: "rec-1",
    email: "friend@example.com",
    userId: "user-1",
    organizationId: null,
    isDefault: false,
    verified: true,
}

beforeEach(() => {
    vi.resetAllMocks()
    mocks.transaction.mockImplementation(async (run: (tx: unknown) => unknown) => run({ recipient: mocks }))
})

describe("recipient lists", () => {
    it.each([
        ["getRecipientsWithAliasCount", getRecipientsWithAliasCount],
        ["getVerifiedRecipients", getVerifiedRecipients],
    ])("%s leaves the verification token in the database", async (_name, list) => {
        mocks.findMany.mockResolvedValue([])

        await list(scope)

        expect(mocks.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ omit: { verificationToken: true, verificationExpiry: true } }),
        )
    })

    it("counts aliases that forward to the recipient second", async () => {
        mocks.findMany.mockResolvedValue([{ ...recipient, _count: { aliasRecipients: 2, aliases: 1 } }])

        const [listed] = await getRecipientsWithAliasCount(scope)

        expect(listed!._count).toEqual({ aliases: 3 })
        // Aliases without forwarding rows are the only ones counted by recipientId,
        // or a primary recipient would be counted twice.
        expect(mocks.findMany.mock.lastCall![0].include._count.select).toEqual({
            aliasRecipients: true,
            aliases: { where: { aliasRecipients: { none: {} } } },
        })
    })
})

describe("RecipientService.deleteRecipient", () => {
    it("refuses a recipient that is only a secondary forwarding target", async () => {
        mocks.findFirst.mockResolvedValue({ ...recipient, _count: { aliasRecipients: 1, aliases: 0 } })

        await expect(RecipientService.deleteRecipient(scope, "rec-1")).rejects.toBeInstanceOf(ValidationError)
        expect(mocks.deleteMany).not.toHaveBeenCalled()
    })

    it("refuses when an alias starts forwarding there before the delete", async () => {
        mocks.findFirst.mockResolvedValue({ ...recipient, _count: { aliasRecipients: 0, aliases: 0 } })
        mocks.deleteMany.mockResolvedValue({ count: 0 })

        await expect(RecipientService.deleteRecipient(scope, "rec-1")).rejects.toBeInstanceOf(ValidationError)
        expect(mocks.deleteMany).toHaveBeenCalledWith({
            where: expect.objectContaining({
                id: "rec-1",
                userId: "user-1",
                isDefault: false,
                aliasRecipients: { none: {} },
            }),
        })
    })
})

describe("RecipientService.verifyByToken", () => {
    it("answers that a recipient is already verified when its link is opened again", async () => {
        const row: Record<string, unknown> = {
            ...recipient,
            verified: false,
            verificationToken: "stored",
            verificationExpiry: new Date(Date.now() + 60_000),
        }
        mocks.findFirst.mockImplementation(async () => (row.verificationToken ? { ...row } : null))
        mocks.findUnique.mockImplementation(async () => (row.verificationToken ? { ...row } : null))
        mocks.update.mockImplementation(async ({ data }) => Object.assign(row, data))

        await expect(RecipientService.verifyByToken("token")).resolves.toMatchObject({ alreadyVerified: false })
        expect(row).toMatchObject({ verified: true, verificationExpiry: null })
        await expect(RecipientService.verifyByToken("token")).resolves.toMatchObject({ alreadyVerified: true })
    })
})

describe("RecipientService.ensureDefaultRecipient", () => {
    const account = { ...recipient, id: "rec-account", email: "me@example.com" }

    it("keeps an existing default without opening a transaction", async () => {
        mocks.findFirst.mockResolvedValue({ ...recipient, isDefault: true })

        await expect(RecipientService.ensureDefaultRecipient("user-1", "me@example.com")).resolves.toMatchObject({
            id: "rec-1",
        })
        expect(mocks.transaction).not.toHaveBeenCalled()
    })

    it("creates the account address as a verified default", async () => {
        mocks.findFirst.mockResolvedValue(null)

        await RecipientService.ensureDefaultRecipient("user-1", "Me@Example.com")

        expect(mocks.create).toHaveBeenCalledWith({
            data: { userId: "user-1", email: "me@example.com", verified: true, isDefault: true },
        })
        expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" })
    })

    it("finds the default a concurrent request created instead of adding a second one", async () => {
        const conflict = new Prisma.PrismaClientKnownRequestError("Write conflict", {
            code: "P2034",
            clientVersion: "test",
        })
        mocks.findFirst.mockResolvedValue(null)
        mocks.transaction.mockImplementationOnce(async () => {
            mocks.findFirst.mockResolvedValue({ ...recipient, isDefault: true })
            throw conflict
        })

        await expect(RecipientService.ensureDefaultRecipient("user-1", "me@example.com")).resolves.toMatchObject({
            id: "rec-1",
        })
        expect(mocks.create).not.toHaveBeenCalled()
    })

    it("verifies the account address when it was added but its link never opened", async () => {
        mocks.findFirst.mockImplementation(async ({ where }) =>
            where.isDefault ? null : { ...account, verified: false },
        )

        await RecipientService.ensureDefaultRecipient("user-1", "me@example.com")

        expect(mocks.update).toHaveBeenCalledWith({
            where: { id: "rec-account" },
            data: { verified: true, verificationExpiry: null, isDefault: true },
        })
        expect(mocks.create).not.toHaveBeenCalled()
    })
})
