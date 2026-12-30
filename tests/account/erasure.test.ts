import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    dropFindMany: vi.fn(),
    dropFileFindMany: vi.fn(),
    orphanedFileDeleteMany: vi.fn(),
    deleteObjects: vi.fn(),
    deleteObject: vi.fn(),
    abortMultipartUpload: vi.fn(),
    deleteDropFilesAndReleaseQuota: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        drop: { findMany: mocks.dropFindMany },
        dropFile: { findMany: mocks.dropFileFindMany },
        orphanedFile: { deleteMany: mocks.orphanedFileDeleteMany },
    },
}))

vi.mock("@/lib/infra/storage", () => ({
    abortMultipartUpload: mocks.abortMultipartUpload,
    deleteObjects: mocks.deleteObjects,
    deleteObject: mocks.deleteObject,
}))

vi.mock("@/lib/services/drop/storage", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/services/drop/storage")>()),
    deleteDropFilesAndReleaseQuota: mocks.deleteDropFilesAndReleaseQuota,
}))

vi.mock("@/lib/logger", () => ({
    createLogger: vi.fn(() => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() })),
}))

import { eraseUserDrops } from "@/lib/services/erasure"

describe("eraseUserDrops", () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it("keeps files that could not be deleted recorded as orphaned", async () => {
        mocks.dropFindMany.mockResolvedValue([{ id: "drop_1" }])
        mocks.dropFileFindMany.mockResolvedValue([
            { storageKey: "key_1", size: BigInt(1) },
            { storageKey: "key_2", size: BigInt(2) },
        ])
        mocks.deleteDropFilesAndReleaseQuota.mockResolvedValue({
            files: [
                { storageKey: "key_1", s3UploadId: null, size: BigInt(1) },
                { storageKey: "key_2", s3UploadId: null, size: BigInt(2) },
            ],
            deletedFiles: 2,
            releasedBytes: BigInt(3),
        })
        mocks.deleteObjects.mockResolvedValue(["key_2"])
        mocks.orphanedFileDeleteMany.mockResolvedValue({ count: 1 })

        await expect(eraseUserDrops("user_1")).resolves.toMatchObject({ failedKeys: 1 })

        expect(mocks.deleteObjects).toHaveBeenCalledWith(["key_1", "key_2"])
        expect(mocks.deleteObject).not.toHaveBeenCalled()
        // The claim recorded both keys; only the deleted one is cleared.
        expect(mocks.orphanedFileDeleteMany).toHaveBeenCalledExactlyOnceWith({
            where: { storageKey: { in: ["key_1"] } },
        })
        expect(mocks.deleteDropFilesAndReleaseQuota).toHaveBeenCalledWith("drop_1")
    })
})
