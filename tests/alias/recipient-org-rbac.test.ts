/**
 *
 * - Setting/removing a PGP key or changing the default on a shared org
 *   recipient affects mail for the whole team → admin+ (members get
 *   ForbiddenError).
 * - The forwarding-loop guard only considers VERIFIED custom domains, so an
 *   unverified claim (e.g. someone adding gmail.com) can't block recipients.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    getRecipientById: vi.fn(),
    recipientUpdateMany: vi.fn(),
    recipientUpdate: vi.fn(),
    domainFindFirst: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        domain: { findFirst: mocks.domainFindFirst },
        recipient: { updateMany: mocks.recipientUpdateMany, update: mocks.recipientUpdate },
        $transaction: vi.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
    },
}))
vi.mock("@/lib/data/recipient", () => ({
    getRecipientsWithAliasCount: vi.fn(),
    getVerifiedRecipients: vi.fn(),
    getRecipientById: mocks.getRecipientById,
    getRecipientByIdWithAliasCount: vi.fn(),
    getRecipientByScopeAndEmail: vi.fn(),
    getRecipientByVerificationToken: vi.fn(),
    getDefaultRecipient: vi.fn(),
}))
vi.mock("@/lib/data/user", () => ({ getUserById: vi.fn().mockResolvedValue(null) }))
vi.mock("@/lib/email/send", () => ({ sendRecipientVerificationEmail: vi.fn() }))

import { orgScope, personalScope } from "@/lib/auth/ownership"
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors"
import { RecipientService } from "@/lib/services/recipient"

const orgRecipient = { id: "rec-1", email: "team@example.com", userId: "admin-1", organizationId: "org-1" }

describe("RecipientService PGP key management RBAC", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getRecipientById.mockResolvedValue(orgRecipient)
    })

    it("forbids a member from setting a shared org recipient's PGP key", async () => {
        await expect(
            RecipientService.setPgpKey(
                orgScope("member-1", "org-1", "member"),
                "rec-1",
                "-----BEGIN PGP PUBLIC KEY BLOCK-----",
            ),
        ).rejects.toBeInstanceOf(ForbiddenError)
        expect(mocks.recipientUpdateMany).not.toHaveBeenCalled()
    })

    it("forbids a member from removing a shared org recipient's PGP key", async () => {
        await expect(
            RecipientService.removePgpKey(orgScope("member-1", "org-1", "member"), "rec-1"),
        ).rejects.toBeInstanceOf(ForbiddenError)
        expect(mocks.recipientUpdateMany).not.toHaveBeenCalled()
    })

    it("allows an org admin to remove it", async () => {
        await expect(RecipientService.removePgpKey(orgScope("admin-2", "org-1", "admin"), "rec-1")).resolves.toEqual({
            success: true,
        })
    })

    it("allows a personal owner to remove their own key", async () => {
        mocks.getRecipientById.mockResolvedValue({ ...orgRecipient, userId: "user-1", organizationId: null })

        await expect(RecipientService.removePgpKey(personalScope("user-1"), "rec-1")).resolves.toEqual({
            success: true,
        })
    })

    it("turns subject encryption off together with the key", async () => {
        await RecipientService.removePgpKey(orgScope("admin-2", "org-1", "admin"), "rec-1")

        expect(mocks.recipientUpdateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ pgpPublicKey: null, pgpEncryptSubject: false }),
            }),
        )
    })
})

describe("RecipientService.setPgpEncryptSubject", () => {
    const keyed = { ...orgRecipient, pgpPublicKey: "-----BEGIN PGP PUBLIC KEY BLOCK-----" }

    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getRecipientById.mockResolvedValue(keyed)
    })

    it("forbids a member from changing it on a shared org recipient", async () => {
        await expect(
            RecipientService.setPgpEncryptSubject(orgScope("member-1", "org-1", "member"), "rec-1", true),
        ).rejects.toBeInstanceOf(ForbiddenError)
        expect(mocks.recipientUpdateMany).not.toHaveBeenCalled()
    })

    it("lets an org admin turn it on, scoped to the recipient", async () => {
        await RecipientService.setPgpEncryptSubject(orgScope("admin-2", "org-1", "admin"), "rec-1", true)

        expect(mocks.recipientUpdateMany).toHaveBeenCalledWith({
            where: expect.objectContaining({ id: "rec-1", organizationId: "org-1" }),
            data: { pgpEncryptSubject: true },
        })
    })

    it("refuses to turn it on without a PGP key", async () => {
        mocks.getRecipientById.mockResolvedValue({ ...keyed, pgpPublicKey: null })

        await expect(
            RecipientService.setPgpEncryptSubject(orgScope("admin-2", "org-1", "admin"), "rec-1", true),
        ).rejects.toBeInstanceOf(ValidationError)
        expect(mocks.recipientUpdateMany).not.toHaveBeenCalled()
    })

    it("always allows turning it off", async () => {
        mocks.getRecipientById.mockResolvedValue({ ...keyed, pgpPublicKey: null })

        await RecipientService.setPgpEncryptSubject(orgScope("admin-2", "org-1", "admin"), "rec-1", false)

        expect(mocks.recipientUpdateMany).toHaveBeenCalledWith(
            expect.objectContaining({ data: { pgpEncryptSubject: false } }),
        )
    })

    it("reports a recipient outside the scope as not found", async () => {
        mocks.getRecipientById.mockResolvedValue(null)

        await expect(
            RecipientService.setPgpEncryptSubject(personalScope("user-1"), "rec-1", true),
        ).rejects.toBeInstanceOf(NotFoundError)
    })
})

describe("RecipientService.setAsDefault RBAC", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getRecipientById.mockResolvedValue({ ...orgRecipient, verified: true })
    })

    it("forbids a member from changing the team's default recipient", async () => {
        await expect(
            RecipientService.setAsDefault(orgScope("member-1", "org-1", "member"), "rec-1"),
        ).rejects.toBeInstanceOf(ForbiddenError)
        expect(mocks.recipientUpdate).not.toHaveBeenCalled()
    })

    it("allows an org admin", async () => {
        await RecipientService.setAsDefault(orgScope("admin-2", "org-1", "admin"), "rec-1")
        expect(mocks.recipientUpdateMany).toHaveBeenCalledWith({
            where: { organizationId: "org-1", isDefault: true },
            data: { isDefault: false },
        })
        expect(mocks.recipientUpdate).toHaveBeenCalledWith({ where: { id: "rec-1" }, data: { isDefault: true } })
    })

    it("allows a personal owner", async () => {
        mocks.getRecipientById.mockResolvedValue({
            ...orgRecipient,
            verified: true,
            userId: "user-1",
            organizationId: null,
        })
        await RecipientService.setAsDefault(personalScope("user-1"), "rec-1")
        expect(mocks.recipientUpdate).toHaveBeenCalled()
    })
})

describe("RecipientService.addRecipient forwarding-loop guard", () => {
    beforeEach(() => vi.clearAllMocks())

    it("only matches verified custom domains", async () => {
        mocks.domainFindFirst.mockResolvedValue(null)

        // getUserById → null makes the call stop right after the domain guard.
        await expect(
            RecipientService.addRecipient(personalScope("user-1"), "someone@gmail.com"),
        ).rejects.toBeInstanceOf(NotFoundError)
        expect(mocks.domainFindFirst).toHaveBeenCalledWith({ where: { domain: "gmail.com", verified: true } })
    })

    it("rejects an address on a verified alias domain", async () => {
        mocks.domainFindFirst.mockResolvedValue({ id: "d1" })

        await expect(RecipientService.addRecipient(personalScope("user-1"), "x@acme.com")).rejects.toBeInstanceOf(
            ValidationError,
        )
    })
})
