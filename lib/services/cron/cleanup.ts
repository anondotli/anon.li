import "server-only"

import { DAY_MS, HOUR_MS } from "@/lib/constants"
import { sendDropExpiringEmail } from "@/lib/email/send"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { DeletionService } from "@/lib/services/deletion"
import { DropCleanupService } from "@/lib/services/drop/cleanup"
import { FormCleanupService } from "@/lib/services/form/cleanup"

const logger = createLogger("CronCleanup")

type CleanupTaskResult = { found: number; deleted: number; errors: string[] }

const EMPTY_RESULT: CleanupTaskResult = { found: 0, deleted: 0, errors: [] }

/** Days an OAuth token row is kept after the token itself expired. */
const OAUTH_TOKEN_RETENTION_DAYS = 30

/**
 * The daily cleanup job. Tasks run SEQUENTIALLY in an order that keeps their
 * predicates effectively non-overlapping:
 *
 *   1. incomplete uploads           — orphan uploadComplete=false drops first
 *   2. incomplete files             — per-file orphans on otherwise-complete drops
 *   3. download-limit-exceeded      — soft-delete fallback only
 *   4. expired drops                — expired drops not yet soft-deleted
 *   5. soft-deleted drops           — the single hard-delete + quota-reclaim pipeline
 *   6. expired form submissions     — form retention, deleting attached drops
 *   7. deleted forms                — hard-delete soft-deleted forms after grace
 *   8. old form usage events        — prune content-free quota IDs after 90 days
 *   9. orphaned files               — storage-only GC of previously failed deletes
 *  10. expired sessions             — unrelated
 *  11. expired OAuth tokens         — rows long past expiry; registered clients stay
 *  12. interrupted account deletion — last, because one large account can take minutes
 *
 * A failing task is logged and recorded; the remaining tasks still run.
 */
export async function handleCleanupCron() {
    const now = new Date()
    const taskErrors: string[] = []

    async function runTask<T>(name: string, fallback: T, fn: () => Promise<T>): Promise<T> {
        try {
            return await fn()
        } catch (error) {
            logger.error(`Cleanup task "${name}" failed`, error)
            taskErrors.push(`${name}: ${error instanceof Error ? error.message : "unknown error"}`)
            return fallback
        }
    }

    const incompleteUploads = await runTask("incompleteUploads", EMPTY_RESULT, () =>
        DropCleanupService.cleanupIncompleteUploads(),
    )
    const incompleteFiles = await runTask("incompleteFiles", EMPTY_RESULT, () =>
        DropCleanupService.cleanupIncompleteFiles(),
    )
    const downloadLimitExceeded = await runTask("downloadLimitExceeded", EMPTY_RESULT, () =>
        DropCleanupService.cleanupDownloadLimitExceededDrops(),
    )
    const expiredDrops = await runTask("expiredDrops", EMPTY_RESULT, () => DropCleanupService.cleanupExpiredDrops())
    const softDeleted = await runTask("softDeleted", EMPTY_RESULT, () => DropCleanupService.cleanupSoftDeletedDrops())
    const expiredFormSubmissions = await runTask("expiredFormSubmissions", EMPTY_RESULT, () =>
        FormCleanupService.cleanupExpiredSubmissions(),
    )
    const deletedForms = await runTask("deletedForms", EMPTY_RESULT, () => FormCleanupService.cleanupDeletedForms())
    const oldFormUsageEvents = await runTask("oldFormUsageEvents", EMPTY_RESULT, () =>
        FormCleanupService.cleanupOldUsageEvents(),
    )
    const orphanedFiles = await runTask("orphanedFiles", EMPTY_RESULT, () => DropCleanupService.cleanupOrphanedFiles())
    const expiredSessionsDeleted = await runTask("expiredSessions", 0, async () => {
        const result = await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } })
        return result.count
    })

    const expiredOauthTokensDeleted = await runTask("expiredOauthTokens", 0, async () => {
        const where = { expiresAt: { lt: new Date(now.getTime() - OAUTH_TOKEN_RETENTION_DAYS * DAY_MS) } }
        const accessTokens = await prisma.oauthAccessToken.deleteMany({ where })
        const refreshTokens = await prisma.oauthRefreshToken.deleteMany({ where })
        return accessTokens.count + refreshTokens.count
    })
    const interruptedDeletions = await runTask("interruptedDeletions", EMPTY_RESULT, () =>
        DeletionService.resumeInterruptedDeletions(),
    )

    const notifications = await notifyExpiringDrops(now)

    const errors = [
        ...taskErrors,
        ...expiredDrops.errors,
        ...incompleteUploads.errors,
        ...downloadLimitExceeded.errors,
        ...softDeleted.errors,
        ...orphanedFiles.errors,
        ...incompleteFiles.errors,
        ...expiredFormSubmissions.errors,
        ...deletedForms.errors,
        ...oldFormUsageEvents.errors,
        ...interruptedDeletions.errors,
        ...notifications.errors,
    ]

    return {
        expiredDropsDeleted: expiredDrops.deleted,
        expiredDropsFound: expiredDrops.found,
        incompleteUploadsDeleted: incompleteUploads.deleted,
        downloadLimitExceededDeleted: downloadLimitExceeded.deleted,
        softDeletedDropsCleaned: softDeleted.deleted,
        expiredFormSubmissionsDeleted: expiredFormSubmissions.deleted,
        expiredFormSubmissionsFound: expiredFormSubmissions.found,
        deletedFormsCleaned: deletedForms.deleted,
        deletedFormsFound: deletedForms.found,
        oldFormUsageEventsDeleted: oldFormUsageEvents.deleted,
        orphanedFilesDeleted: orphanedFiles.deleted,
        incompleteFilesDeleted: incompleteFiles.deleted,
        expiredSessionsDeleted,
        expiredOauthTokensDeleted,
        interruptedDeletionsFound: interruptedDeletions.found,
        interruptedDeletionsCompleted: interruptedDeletions.deleted,
        expiringNotificationsSent: notifications.sent,
        errors: errors.length > 0 ? errors : undefined,
    }
}

/**
 * Warn owners about drops expiring within 48 hours — every not-yet-notified
 * one, not a fixed 24–48h band, so a failed send is retried on the next run
 * instead of the drop sliding out of the window. Drops created less than a day
 * ago are skipped so a short-lived share isn't warned about right away.
 */
async function notifyExpiringDrops(now: Date): Promise<{ sent: number; errors: string[] }> {
    const expiringDrops = await prisma.drop.findMany({
        where: {
            expiresAt: { gt: now, lte: new Date(now.getTime() + 2 * DAY_MS) },
            createdAt: { lte: new Date(now.getTime() - DAY_MS) },
            deletedAt: null,
            userId: { not: null },
            expiryNotifiedAt: null,
            // Form attachments are not user-facing Drops (mirrors
            // DropService.listDrops): never mail their owners about them.
            formSubmission: null,
            formStagingId: null,
            uploadTokens: { none: { formId: { not: null } } },
        },
        select: { id: true, expiresAt: true, user: { select: { email: true } } },
        // Bound the scan. At current scale this is effectively the full set; if a
        // single window ever exceeds this, switch to cursor batching.
        take: 1000,
    })

    let sent = 0
    const errors: string[] = []
    for (const drop of expiringDrops) {
        if (!drop.user?.email || !drop.expiresAt) continue

        // Claim before sending so a drop is never emailed twice, even if two runs
        // overlap; release the claim when the send fails so the next run retries.
        const claim = await prisma.drop.updateMany({
            where: { id: drop.id, expiryNotifiedAt: null },
            data: { expiryNotifiedAt: now },
        })
        if (claim.count === 0) continue

        const hoursRemaining = Math.ceil((drop.expiresAt.getTime() - now.getTime()) / HOUR_MS)
        const delivered = await sendDropExpiringEmail(drop.user.email, hoursRemaining).then(
            (result) => result.success,
            (error: unknown) => {
                logger.error("Failed to send expiry notification", error, { dropId: drop.id })
                return false
            },
        )
        if (delivered) {
            sent++
            continue
        }

        logger.error("Expiry notification was not sent", undefined, { dropId: drop.id })
        errors.push(`expiryNotification:${drop.id}`)
        try {
            await prisma.drop.updateMany({
                where: { id: drop.id, expiryNotifiedAt: now },
                data: { expiryNotifiedAt: null },
            })
        } catch (error) {
            logger.error("Failed to release expiry notification claim", error, { dropId: drop.id })
        }
    }
    return { sent, errors }
}
