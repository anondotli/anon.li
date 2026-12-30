import "server-only"

/**
 * Resource Erasure Pipeline
 *
 * Shared functions for deleting storage objects with retry tracking.
 * Used by account deletion, admin takedown, and downgrade cleanup.
 */

import { prisma } from "@/lib/prisma"
import { deleteClaimedStorage, deleteDropFilesAndReleaseQuota } from "@/lib/services/drop/storage"

/**
 * Delete all storage files for a single drop. Files that could not be deleted
 * stay recorded as orphaned files for the daily cleanup.
 * Returns the list of storage keys that failed deletion.
 */
async function eraseDropFiles(dropId: string): Promise<string[]> {
    const claim = await deleteDropFilesAndReleaseQuota(dropId)
    return deleteClaimedStorage(claim.files)
}

/**
 * Delete all storage files for all drops belonging to a user.
 * Uses cursor-based pagination to handle large accounts.
 * Returns total failed keys count.
 */
export async function eraseUserDrops(userId: string): Promise<{ totalFiles: number; failedKeys: number }> {
    let cursor: string | undefined
    let totalFiles = 0
    let failedKeysCount = 0
    const PAGE_SIZE = 50

    while (true) {
        const drops = await prisma.drop.findMany({
            // Personal drops only: org-owned drops (organizationId set) belong to
            // the team and must survive the member's account deletion.
            where: { userId, organizationId: null },
            select: { id: true },
            take: PAGE_SIZE,
            ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
            orderBy: { id: "asc" },
        })

        if (drops.length === 0) break

        for (const drop of drops) {
            const failed = await eraseDropFiles(drop.id)
            totalFiles++
            failedKeysCount += failed.length
        }

        cursor = drops[drops.length - 1]!.id

        if (drops.length < PAGE_SIZE) break
    }

    return { totalFiles, failedKeys: failedKeysCount }
}

/**
 * Delete all storage files for all drops OWNED BY an organization. Call this
 * BEFORE the organization row is deleted (the org-delete cascade removes the
 * drop rows, after which their storage keys are unrecoverable). Mirrors
 * eraseUserDrops but scoped to organizationId.
 */
export async function eraseOrgDrops(organizationId: string): Promise<{ totalFiles: number; failedKeys: number }> {
    let cursor: string | undefined
    let totalFiles = 0
    let failedKeysCount = 0
    const PAGE_SIZE = 50

    while (true) {
        const drops = await prisma.drop.findMany({
            where: { organizationId },
            select: { id: true },
            take: PAGE_SIZE,
            ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
            orderBy: { id: "asc" },
        })

        if (drops.length === 0) break

        for (const drop of drops) {
            const failed = await eraseDropFiles(drop.id)
            totalFiles++
            failedKeysCount += failed.length
        }

        cursor = drops[drops.length - 1]!.id

        if (drops.length < PAGE_SIZE) break
    }

    return { totalFiles, failedKeys: failedKeysCount }
}
