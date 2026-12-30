/**
 * Account-side tasks of the cleanup cron: account deletions that were cut short
 * are finished, and OAuth token rows are pruned well after the token expired.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { prisma, emptyTask } = vi.hoisted(() => {
    const none = () => vi.fn().mockResolvedValue({ count: 0 })
    return {
        prisma: {
            drop: { findMany: vi.fn().mockResolvedValue([]) },
            session: { deleteMany: none() },
            oauthAccessToken: { deleteMany: vi.fn() },
            oauthRefreshToken: { deleteMany: vi.fn() },
            deletionRequest: { findMany: vi.fn() },
        },
        emptyTask: { found: 0, deleted: 0, errors: [] },
    }
})

vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/billing/stripe", () => ({ stripe: {} }))
vi.mock("@/lib/services/drop/cleanup", () => ({
    DropCleanupService: {
        cleanupExpiredDrops: vi.fn().mockResolvedValue(emptyTask),
        cleanupIncompleteUploads: vi.fn().mockResolvedValue(emptyTask),
        cleanupDownloadLimitExceededDrops: vi.fn().mockResolvedValue(emptyTask),
        cleanupSoftDeletedDrops: vi.fn().mockResolvedValue(emptyTask),
        cleanupOrphanedFiles: vi.fn().mockResolvedValue(emptyTask),
        cleanupIncompleteFiles: vi.fn().mockResolvedValue(emptyTask),
    },
}))
vi.mock("@/lib/services/form/cleanup", () => ({
    FormCleanupService: {
        cleanupExpiredSubmissions: vi.fn().mockResolvedValue(emptyTask),
        cleanupDeletedForms: vi.fn().mockResolvedValue(emptyTask),
        cleanupOldUsageEvents: vi.fn().mockResolvedValue(emptyTask),
    },
}))

import { DAY_MS, HOUR_MS } from "@/lib/constants"
import { handleCleanupCron } from "@/lib/services/cron/cleanup"
import { DeletionService } from "@/lib/services/deletion"

const NOW = new Date("2026-06-15T01:00:00.000Z")

beforeEach(() => {
    vi.useFakeTimers({ now: NOW })
    prisma.oauthAccessToken.deleteMany.mockResolvedValue({ count: 0 })
    prisma.oauthRefreshToken.deleteMany.mockResolvedValue({ count: 0 })
    prisma.deletionRequest.findMany.mockResolvedValue([])
    return () => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    }
})

describe("cleanup cron: OAuth tokens", () => {
    it("deletes token rows 30 days after they expired and counts both kinds", async () => {
        prisma.oauthAccessToken.deleteMany.mockResolvedValue({ count: 2 })
        prisma.oauthRefreshToken.deleteMany.mockResolvedValue({ count: 3 })

        const result = await handleCleanupCron()

        const where = { expiresAt: { lt: new Date(NOW.getTime() - 30 * DAY_MS) } }
        expect(prisma.oauthAccessToken.deleteMany).toHaveBeenCalledWith({ where })
        expect(prisma.oauthRefreshToken.deleteMany).toHaveBeenCalledWith({ where })
        expect(result).toMatchObject({ expiredOauthTokensDeleted: 5, errors: undefined })
    })
})

describe("cleanup cron: interrupted account deletions", () => {
    function stubDeletionSteps() {
        const steps: string[] = []
        vi.spyOn(DeletionService, "findSoleOwnerOrganizations").mockResolvedValue([])
        vi.spyOn(DeletionService, "processDeletion").mockImplementation(async (id) => void steps.push(`process ${id}`))
        vi.spyOn(DeletionService, "completeDeletion").mockImplementation(
            async (id) => void steps.push(`complete ${id}`),
        )
        return steps
    }

    it("finishes requests older than an hour, oldest first and in bounded batches", async () => {
        const steps = stubDeletionSteps()
        prisma.deletionRequest.findMany.mockResolvedValue([
            { id: "dr_1", userId: "user_1" },
            { id: "dr_2", userId: "user_2" },
        ])

        const result = await handleCleanupCron()

        expect(prisma.deletionRequest.findMany).toHaveBeenCalledWith({
            where: { requestedAt: { lt: new Date(NOW.getTime() - HOUR_MS) } },
            select: { id: true, userId: true },
            orderBy: { requestedAt: "asc" },
            take: 20,
        })
        expect(steps).toEqual(["process dr_1", "complete dr_1", "process dr_2", "complete dr_2"])
        expect(result).toMatchObject({ interruptedDeletionsFound: 2, interruptedDeletionsCompleted: 2 })
        expect(result.errors).toBeUndefined()
    })

    it("reports a request that fails again, leaves it for the next run and goes on", async () => {
        const steps = stubDeletionSteps()
        vi.mocked(DeletionService.processDeletion).mockRejectedValueOnce(new Error("Stripe is down"))
        prisma.deletionRequest.findMany.mockResolvedValue([
            { id: "dr_1", userId: "user_1" },
            { id: "dr_2", userId: "user_2" },
        ])

        const result = await handleCleanupCron()

        expect(steps).toEqual(["process dr_2", "complete dr_2"])
        expect(result).toMatchObject({
            interruptedDeletionsCompleted: 1,
            errors: ["accountDeletion:dr_1"],
        })
    })

    it("does not delete someone who has become the only owner of a team", async () => {
        const steps = stubDeletionSteps()
        vi.mocked(DeletionService.findSoleOwnerOrganizations).mockResolvedValue([{ id: "org_1", name: "Acme" }])
        prisma.deletionRequest.findMany.mockResolvedValue([{ id: "dr_1", userId: "user_1" }])

        const result = await handleCleanupCron()

        expect(steps).toEqual([])
        expect(result.errors).toEqual(["accountDeletion:dr_1"])
    })
})
