/**
 * Form attachment staging: the staging Drop belongs to the form's owner (the
 * team for team forms), the token is bound to the form, the per-form cap holds,
 * and a failed binding leaves no Drop behind.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { prisma, createDrop, deleteDrop, issueUploadToken, assertAcceptingSubmissions, validateFormUploadManifest } =
    vi.hoisted(() => ({
        prisma: {
            form: { findUnique: vi.fn() },
            member: { findMany: vi.fn() },
            uploadToken: { count: vi.fn(), updateMany: vi.fn() },
            drop: { updateMany: vi.fn() },
            $transaction: vi.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
        },
        createDrop: vi.fn(),
        deleteDrop: vi.fn(),
        issueUploadToken: vi.fn(),
        assertAcceptingSubmissions: vi.fn(),
        validateFormUploadManifest: vi.fn(),
    }))

vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/services/drop/service", () => ({ DropService: { createDrop, deleteDrop } }))
vi.mock("@/lib/services/drop/upload-token", () => ({ issueUploadToken, FORM_UPLOAD_TOKEN_TTL_MS: 21_600_000 }))
vi.mock("@/lib/services/form/service", () => ({ FormService: { assertAcceptingSubmissions } }))
vi.mock("@/lib/services/form/upload", () => ({ validateFormUploadManifest }))

import { stageFormUpload } from "@/lib/services/form/staging"

const request = { iv: "AAAAAAAAAAAAAAAA", files: [{ fieldId: "f1", size: 10, mimeType: "text/plain" }] }
const expiresAt = new Date("2026-11-08T00:00:00Z")

beforeEach(() => {
    prisma.form.findUnique.mockResolvedValue({ userId: "owner-1", organizationId: null })
    prisma.uploadToken.count.mockResolvedValue(0)
    prisma.drop.updateMany.mockResolvedValue({ count: 1 })
    prisma.uploadToken.updateMany.mockResolvedValue({ count: 1 })
    createDrop.mockResolvedValue({ dropId: "drop-1", expiresAt })
    deleteDrop.mockResolvedValue(undefined)
    issueUploadToken.mockResolvedValue("raw-token")
})

describe("stageFormUpload", () => {
    it("stages a personal form's upload under its owner and binds the token to the form", async () => {
        await expect(stageFormUpload("form-1", request)).resolves.toEqual({
            dropId: "drop-1",
            uploadToken: "raw-token",
            expiresAt,
        })

        expect(createDrop).toHaveBeenCalledWith(
            { userId: "owner-1", organizationId: null, role: null },
            { iv: request.iv, fileCount: 1, expiry: 1 },
        )
        expect(issueUploadToken).toHaveBeenCalledWith("drop-1", 21_600_000)
        expect(prisma.drop.updateMany).toHaveBeenCalledWith({
            where: { id: "drop-1", deletedAt: null },
            data: { formStagingId: "form-1" },
        })
        expect(prisma.uploadToken.updateMany).toHaveBeenCalledWith({
            where: { dropId: "drop-1" },
            data: { formId: "form-1" },
        })
    })

    it("stages a team form's upload under the team, attributed to the creator while still a member", async () => {
        prisma.form.findUnique.mockResolvedValue({ userId: "creator", organizationId: "org-1" })
        prisma.member.findMany.mockResolvedValue([
            { userId: "first-owner", role: "owner" },
            { userId: "creator", role: "member" },
        ])

        await stageFormUpload("form-1", request)

        expect(createDrop).toHaveBeenCalledWith(
            { userId: "creator", organizationId: "org-1", role: "member" },
            expect.anything(),
        )
    })

    it("falls back to the earliest owner once the creator has left the team", async () => {
        prisma.form.findUnique.mockResolvedValue({ userId: "departed", organizationId: "org-1" })
        prisma.member.findMany.mockResolvedValue([
            { userId: "member-1", role: "member" },
            { userId: "owner-1", role: "owner" },
        ])

        await stageFormUpload("form-1", request)

        expect(createDrop).toHaveBeenCalledWith(
            { userId: "owner-1", organizationId: "org-1", role: "owner" },
            expect.anything(),
        )
    })

    it("refuses a form without an owner", async () => {
        prisma.form.findUnique.mockResolvedValue({ userId: null, organizationId: null })

        await expect(stageFormUpload("form-1", request)).rejects.toMatchObject({
            name: "NotFoundError",
            message: "Form owner missing",
        })
        expect(createDrop).not.toHaveBeenCalled()
    })

    it("caps the uploads in flight per form", async () => {
        prisma.uploadToken.count.mockResolvedValue(50)

        await expect(stageFormUpload("form-1", request)).rejects.toMatchObject({ name: "ValidationError" })
        expect(createDrop).not.toHaveBeenCalled()
    })

    it("keeps accepting uploads while a handful of abandoned ones wait to expire", async () => {
        prisma.uploadToken.count.mockResolvedValue(49)

        await expect(stageFormUpload("form-1", request)).resolves.toMatchObject({ dropId: "drop-1" })
    })

    it("deletes the staging drop when the token can't be bound", async () => {
        prisma.uploadToken.updateMany.mockResolvedValue({ count: 0 })

        await expect(stageFormUpload("form-1", request)).rejects.toThrow("Unable to bind form upload token")
        expect(deleteDrop).toHaveBeenCalledWith("drop-1", { userId: "owner-1", organizationId: null, role: null })
    })
})
