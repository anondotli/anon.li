import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/prisma", () => ({
    prisma: {
        $executeRaw: vi.fn(),
        $queryRaw: vi.fn(),
        $transaction: vi.fn(),
        orphanedFile: { createMany: vi.fn(), deleteMany: vi.fn() },
    },
}))
vi.mock("@/lib/infra/storage", () => ({
    abortMultipartUpload: vi.fn(),
    deleteObject: vi.fn(),
    deleteObjects: vi.fn(),
}))
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}))

import { abortMultipartUpload, deleteObject, deleteObjects } from "@/lib/infra/storage"
import { prisma } from "@/lib/prisma"
import {
    deleteClaimedStorage,
    deleteDropFileAndReleaseQuota,
    deleteDropFilesAndReleaseQuota,
    deletePendingDropFileAndReleaseQuota,
    deleteStaleUploadFilesAndReleaseQuota,
} from "@/lib/services/drop/storage"

beforeEach(() => {
    vi.clearAllMocks()
    ;(prisma.$transaction as ReturnType<typeof vi.fn>).mockImplementation(async (callback: (tx: unknown) => unknown) =>
        callback(prisma),
    )
})

describe("deleteDropFileAndReleaseQuota", () => {
    it("reports only the caller that atomically claimed a file", async () => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>)
            .mockResolvedValueOnce([{ storageKey: "key-1", s3UploadId: "upload-1", size: BigInt(300) }])
            .mockResolvedValueOnce([])

        await expect(deleteDropFileAndReleaseQuota("file-1")).resolves.toEqual({
            storageKey: "key-1",
            s3UploadId: "upload-1",
            size: BigInt(300),
        })
        await expect(deleteDropFileAndReleaseQuota("file-1")).resolves.toBeNull()
    })

    it("derives both possible quota owners from the parent drop in SQL", async () => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValue([
            { storageKey: "org-key", s3UploadId: null, size: BigInt(1) },
        ])

        await expect(deleteDropFileAndReleaseQuota("org-file")).resolves.toEqual({
            storageKey: "org-key",
            s3UploadId: null,
            size: BigInt(1),
        })

        const sql = ((prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as TemplateStringsArray).join(
            "?",
        )
        expect(sql).toContain('FROM deleted_file, "drops" AS parent')
        expect(sql).toContain('owner."id" = parent."userId"')
        expect(sql).toContain('UPDATE "organizations" AS owner')
        expect(sql).toContain('owner."id" = parent."organizationId"')
    })

    it.each([
        ["any file", deleteDropFileAndReleaseQuota],
        ["a pending file", deletePendingDropFileAndReleaseQuota],
    ])("records the storage key as an orphan in the statement that deletes %s", async (_name, claimFile) => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValue([])

        await claimFile("file-1")

        const sql = ((prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as TemplateStringsArray).join(
            "?",
        )
        expect(sql).toMatch(/INSERT INTO "orphaned_files" \("id", "storageKey"\)\s+SELECT [^\n]+\s+FROM deleted_file/)
    })
})

describe("deletePendingDropFileAndReleaseQuota", () => {
    it("claims only a file that is still pending", async () => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>)
            .mockResolvedValueOnce([{ storageKey: "pending-key", s3UploadId: "pending-upload", size: BigInt(40) }])
            .mockResolvedValueOnce([])

        await expect(deletePendingDropFileAndReleaseQuota("file-1")).resolves.toEqual({
            storageKey: "pending-key",
            s3UploadId: "pending-upload",
            size: BigInt(40),
        })
        await expect(deletePendingDropFileAndReleaseQuota("file-1")).resolves.toBeNull()

        const sql = ((prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as TemplateStringsArray).join(
            "?",
        )
        expect(sql).toContain('AND "uploadComplete" = FALSE')
        expect(sql).toContain('RETURNING "dropId", "storageKey", "s3UploadId", "size"')
    })
})

describe("deleteDropFilesAndReleaseQuota", () => {
    it("reports only rows claimed by each whole-drop deletion attempt", async () => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>)
            .mockResolvedValueOnce([{ id: "drop-1", userId: "user-1", organizationId: null }])
            .mockResolvedValueOnce([
                { storageKey: "key-1", s3UploadId: "upload-1", size: BigInt(100) },
                { storageKey: "key-2", s3UploadId: null, size: BigInt(200) },
            ])
            .mockResolvedValueOnce([{ id: "drop-1", userId: "user-1", organizationId: null }])
            .mockResolvedValueOnce([])

        await expect(deleteDropFilesAndReleaseQuota("drop-1")).resolves.toEqual({
            files: [
                { storageKey: "key-1", s3UploadId: "upload-1", size: BigInt(100) },
                { storageKey: "key-2", s3UploadId: null, size: BigInt(200) },
            ],
            deletedFiles: 2,
            releasedBytes: BigInt(300),
        })
        await expect(deleteDropFilesAndReleaseQuota("drop-1")).resolves.toEqual({
            files: [],
            deletedFiles: 0,
            releasedBytes: BigInt(0),
        })

        const parentSql = (
            (prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as TemplateStringsArray
        ).join("?")
        const childSql = (
            (prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[1]?.[0] as TemplateStringsArray
        ).join("?")
        expect(parentSql).toContain('UPDATE "drops"')
        expect(parentSql).toContain('SET "deletedAt" = COALESCE("deletedAt", NOW())')
        expect(childSql).toContain('DELETE FROM "drop_files"')
        expect(childSql).toContain('RETURNING "storageKey", "s3UploadId", "size"')
        expect(prisma.$executeRaw).toHaveBeenCalledTimes(1)
        // The keys are recorded in the claim's own transaction, so a crash
        // before the storage deletion cannot lose them.
        expect(prisma.orphanedFile.createMany).toHaveBeenCalledExactlyOnceWith({
            data: [{ storageKey: "key-1" }, { storageKey: "key-2" }],
        })
        expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "ReadCommitted" })
    })

    it("releases a team drop from the organization counter", async () => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>)
            .mockResolvedValueOnce([{ id: "drop-1", userId: "creator-1", organizationId: "org-1" }])
            .mockResolvedValueOnce([{ storageKey: "key-1", s3UploadId: null, size: BigInt(75) }])

        await expect(deleteDropFilesAndReleaseQuota("drop-1")).resolves.toMatchObject({
            releasedBytes: BigInt(75),
        })

        const sql = ((prisma.$executeRaw as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as TemplateStringsArray).join(
            "?",
        )
        expect(sql).toContain('UPDATE "organizations"')
        expect(sql).not.toContain('UPDATE "users"')
        expect((prisma.$executeRaw as ReturnType<typeof vi.fn>).mock.calls[0]?.[2]).toBe("org-1")
    })

    it("returns a no-op result when no row is returned", async () => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValue([])

        await expect(deleteDropFilesAndReleaseQuota("already-deleted")).resolves.toEqual({
            files: [],
            deletedFiles: 0,
            releasedBytes: BigInt(0),
        })
        expect(prisma.$queryRaw).toHaveBeenCalledTimes(1)
        expect(prisma.$executeRaw).not.toHaveBeenCalled()
    })
})

describe("deleteStaleUploadFilesAndReleaseQuota", () => {
    it("rechecks the staging marker, live token, and accepted-submission guard under the Drop lock", async () => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValue([])

        await expect(
            deleteStaleUploadFilesAndReleaseQuota("staging-drop", new Date("2026-07-15T06:00:00.000Z")),
        ).resolves.toBeNull()

        const call = (prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0]
        const guard = call?.[2] as { strings: string[] }
        const guardSql = guard.strings.join("?")
        expect(guardSql).toContain('target."form_staging_id" IS NOT NULL')
        expect(guardSql).toContain('FROM "form_submissions" AS submission')
        expect(guardSql).toContain('submission."attachedDropId" = target."id"')
        expect(guardSql).toContain('token."expiresAt" >')
    })

    it("allows an unfinished drop time for its reserved bytes, up to the life of its upload URLs", async () => {
        ;(prisma.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValue([])

        await deleteStaleUploadFilesAndReleaseQuota("large-drop", new Date("2026-07-15T06:00:00.000Z"))

        const guard = (prisma.$queryRaw as ReturnType<typeof vi.fn>).mock.calls[0]?.[2] as { strings: string[] }
        const guardSql = guard.strings.join("?").replace(/\s+/g, " ")
        expect(guardSql).toContain(`target."createdAt" + LEAST( INTERVAL '7 days', INTERVAL '6 hours' +`)
        expect(guardSql).toContain('SELECT COALESCE(SUM(file."size"), 0)')
        expect(guardSql).toContain('WHERE file."dropId" = target."id"')
    })
})

describe("deleteClaimedStorage", () => {
    const files = [
        { storageKey: "key-1", s3UploadId: "upload-1", size: BigInt(1) },
        { storageKey: "key-2", s3UploadId: null, size: BigInt(2) },
    ]

    it("clears the orphan records of deleted objects only", async () => {
        vi.mocked(deleteObjects).mockResolvedValue(["key-2"])

        await expect(deleteClaimedStorage(files)).resolves.toEqual(["key-2"])

        expect(abortMultipartUpload).toHaveBeenCalledExactlyOnceWith("key-1", "upload-1")
        expect(prisma.orphanedFile.deleteMany).toHaveBeenCalledExactlyOnceWith({
            where: { storageKey: { in: ["key-1"] } },
        })
    })

    it("falls back to single deletes and keeps the record of what still fails", async () => {
        vi.mocked(deleteObjects).mockRejectedValue(new Error("R2 unavailable"))
        vi.mocked(deleteObject).mockRejectedValueOnce(new Error("R2 unavailable")).mockResolvedValueOnce(undefined)

        await expect(deleteClaimedStorage(files)).resolves.toEqual(["key-1"])

        expect(prisma.orphanedFile.deleteMany).toHaveBeenCalledExactlyOnceWith({
            where: { storageKey: { in: ["key-2"] } },
        })
    })

    it("does not fail a finished deletion because the records could not be cleared", async () => {
        vi.mocked(deleteObjects).mockResolvedValue([])
        ;(prisma.orphanedFile.deleteMany as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("database down"))

        await expect(deleteClaimedStorage(files)).resolves.toEqual([])
    })
})
