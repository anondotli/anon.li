import { beforeEach, describe, expect, it, vi } from "vitest"

const { prisma } = vi.hoisted(() => ({
    prisma: {
        drop: { findMany: vi.fn(), deleteMany: vi.fn() },
    },
}))

vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/infra/storage", () => ({
    deleteObject: vi.fn(),
    deleteObjects: vi.fn().mockResolvedValue([]),
}))
vi.mock("@/lib/services/drop/storage", () => ({
    deleteClaimedStorage: vi.fn(),
    deleteDropFilesAndReleaseQuota: vi.fn().mockResolvedValue({ files: [], deletedFiles: 0, releasedBytes: BigInt(0) }),
}))
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}))

import { DropCleanupService } from "@/lib/services/drop/cleanup"

describe("DropCleanupService.cleanupExpiredDrops and Form attachments", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        prisma.drop.findMany.mockResolvedValue([])
    })

    it("never selects drops attached to a Form submission (FormCleanupService owns them)", async () => {
        await DropCleanupService.cleanupExpiredDrops()
        expect(prisma.drop.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ formSubmission: null, deletedAt: null }),
            }),
        )
    })
})
