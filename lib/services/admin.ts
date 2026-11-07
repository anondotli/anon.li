import "server-only"

import type { Prisma } from "@prisma/client"
import { Resend } from "resend"

import { safeDecryptReportKey } from "@/lib/crypto/report-encryption"
import { emailFrom } from "@/lib/email/from"
import { AbuseWarningEmail } from "@/lib/email/templates/abuse-warning"
import { DropTakedownEmail } from "@/lib/email/templates/drop-takedown"
import { FormTakedownEmail } from "@/lib/email/templates/form-takedown"
import { ReportResolvedEmail } from "@/lib/email/templates/report-resolved"
import { env } from "@/lib/env"
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors"
import { abortMultipartUpload } from "@/lib/infra/storage"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { deleteDropFilesAndReleaseQuota, type ClaimedDropFile } from "@/lib/services/drop/storage"

const SYSTEM_EMAIL_FROM = emailFrom()

// Legacy takedownDrop wrote disabledAt right after takenDownAt in one update.
const LEGACY_TAKEDOWN_DISABLE_WINDOW_MS = 2000

/** ToS strikes at which an account is automatically fully banned. */
const AUTO_BAN_STRIKES = 3

const logger = createLogger("AdminService")

let _resend: Resend | null = null
function getResend(): Resend {
    if (!_resend) {
        _resend = new Resend(env.AUTH_RESEND_KEY)
    }
    return _resend
}

interface BanOptions {
    full?: boolean
    aliasCreation?: boolean
    fileUpload?: boolean
    reason?: string
}

interface ListFilters {
    search?: string
    page?: number
    limit?: number
}

interface DomainFilters extends ListFilters {
    verified?: boolean
    userId?: string
}

export class AdminService {
    private static async _applyViolationStrike(userId: string): Promise<{ violations: number; banned: boolean }> {
        const result = await prisma.$queryRaw<{ tosViolations: number; banned: boolean }[]>`
            UPDATE "users"
            SET "tosViolations" = "tosViolations" + 1,
                "banned" = CASE WHEN "tosViolations" + 1 >= ${AUTO_BAN_STRIKES} THEN true ELSE "banned" END,
                "banReason" = CASE WHEN "tosViolations" + 1 >= ${AUTO_BAN_STRIKES} AND "banned" = false
                    THEN 'Automatic ban: 3 ToS violations reached'
                    ELSE "banReason" END
            WHERE "id" = ${userId}
            RETURNING "tosViolations", "banned"
        `
        const updated = result[0]
        if (!updated) return { violations: 0, banned: false }
        return { violations: updated.tosViolations, banned: updated.banned }
    }

    static async takedownDrop(dropId: string, reason: string) {
        const drop = await prisma.drop.findUnique({
            where: { id: dropId },
            include: {
                user: { select: { id: true, email: true, tosViolations: true } },
            },
        })

        if (!drop) {
            throw new NotFoundError("Drop not found")
        }

        // `takenDown` alone blocks every access path (getDropMetadata, the atomic
        // download-count guard, the v1 download/file routes). Deliberately do NOT
        // touch `disabled`/`disabledAt` — those record the OWNER's own revocation,
        // and overwriting them would lose it on restore (mirrors takedownForm).
        // Conditional on `takenDown: false` so a repeated takedown (double click,
        // second report) is a no-op instead of a second strike toward auto-ban.
        const { count } = await prisma.drop.updateMany({
            where: { id: dropId, takenDown: false },
            data: {
                takenDown: true,
                takedownReason: reason,
                takenDownAt: new Date(),
            },
        })
        if (count === 0) {
            return { violations: drop.user?.tosViolations ?? 0, banned: false, alreadyTakenDown: true }
        }

        // If drop has owner, atomically increment violations and potentially ban
        if (drop.user) {
            const { violations: newViolations, banned: shouldBan } = await AdminService._applyViolationStrike(
                drop.user.id,
            )

            // Send takedown notification email
            if (drop.user.email) {
                try {
                    const { error } = await getResend().emails.send({
                        from: SYSTEM_EMAIL_FROM,
                        to: drop.user.email,
                        subject: "Your anon.li drop was removed",
                        react: DropTakedownEmail({
                            fileId: dropId,
                            reason,
                            strikeCount: newViolations,
                            isBanned: shouldBan,
                        }),
                    })
                    // Resend reports API failures in the result, not by throwing.
                    if (error) logger.error("Failed to send takedown email", error, { dropId })
                } catch (error) {
                    logger.error("Failed to send takedown email", error)
                }
            }

            return { violations: newViolations, banned: shouldBan }
        }

        return { violations: 0, banned: false }
    }

    static async takedownForm(formId: string, reason: string) {
        const form = await prisma.form.findUnique({
            where: { id: formId },
            select: {
                id: true,
                title: true,
                user: { select: { id: true, email: true, tosViolations: true } },
            },
        })

        if (!form) {
            throw new NotFoundError("Form not found")
        }

        // `takenDown` alone closes the form everywhere: assertFormOpen, the
        // atomic submission guard in FormService, getPublicForm (410), and the
        // form-upload token check all test it. Deliberately do NOT touch
        // `disabledByUser`/`active` — those record the OWNER's intent, and
        // overwriting them here loses the value restoreForm would need to put
        // back (there is nowhere else it is preserved).
        // Conditional so a repeated takedown is a no-op, not a second strike.
        const { count } = await prisma.form.updateMany({
            where: { id: formId, takenDown: false },
            data: {
                takenDown: true,
                takedownReason: reason,
                takenDownAt: new Date(),
            },
        })
        if (count === 0) {
            return { violations: form.user?.tosViolations ?? 0, banned: false, alreadyTakenDown: true }
        }

        // form.user is null for an org-owned form whose creating user was deleted
        // (userId SetNull). There's no individual to strike or notify in that case.
        let newViolations = 0
        let shouldBan = false
        if (form.user) {
            const strike = await AdminService._applyViolationStrike(form.user.id)
            newViolations = strike.violations
            shouldBan = strike.banned

            if (form.user.email) {
                try {
                    const { error } = await getResend().emails.send({
                        from: SYSTEM_EMAIL_FROM,
                        to: form.user.email,
                        subject: "Your anon.li form was removed",
                        react: FormTakedownEmail({
                            formId,
                            formTitle: form.title,
                            reason,
                            strikeCount: newViolations,
                            isBanned: shouldBan,
                        }),
                    })
                    if (error) logger.error("Failed to send form takedown email", error, { formId })
                } catch (error) {
                    logger.error("Failed to send form takedown email", error)
                }
            }
        }

        return { violations: newViolations, banned: shouldBan }
    }

    static async restoreForm(formId: string) {
        const form = await prisma.form.findUnique({
            where: { id: formId },
            select: { id: true, takenDown: true, userId: true },
        })

        if (!form) {
            throw new NotFoundError("Form not found")
        }

        if (!form.takenDown) {
            throw new ValidationError("Form is not taken down")
        }

        await prisma.$transaction(async (tx) => {
            // Reverse only the takedown. `disabledByUser`/`active` belong to the
            // owner and are no longer clobbered by takedownForm, so leaving them
            // alone preserves a form the owner had deliberately closed.
            // Conditional on `takenDown: true` so two concurrent restores can't
            // both decrement the owner's strike count.
            const { count } = await tx.form.updateMany({
                where: { id: formId, takenDown: true },
                data: {
                    takenDown: false,
                    takedownReason: null,
                    takenDownAt: null,
                },
            })
            if (count !== 1) {
                throw new ValidationError("Form is not taken down")
            }

            // form.userId is null for an org-owned form whose creating user was
            // deleted (userId SetNull) — no individual to un-strike, and an
            // unguarded `WHERE "id" = NULL` would silently match zero rows.
            if (form.userId) {
                await tx.$executeRaw`
                    UPDATE "users"
                    SET "tosViolations" = GREATEST("tosViolations" - 1, 0)
                    WHERE "id" = ${form.userId}
                `
            }
        })

        return { success: true }
    }

    static async takedownAlias(aliasEmail: string) {
        const alias = await prisma.alias.findFirst({
            where: { email: aliasEmail },
            include: {
                user: { select: { id: true, email: true, tosViolations: true } },
            },
        })

        if (!alias) {
            throw new NotFoundError("Alias not found")
        }

        // Deactivate the alias and stamp the takedown marker. Conditional on
        // `takenDownAt: null` (not `active`) so a repeated takedown is a no-op
        // instead of a second strike, while an owner who paused the alias
        // beforehand still gets the strike.
        const { count } = await prisma.alias.updateMany({
            where: { id: alias.id, takenDownAt: null },
            data: { active: false, takenDownAt: new Date() },
        })
        if (count === 0) {
            // Already taken down: no new strike, but make sure it stays off.
            await prisma.alias.update({ where: { id: alias.id }, data: { active: false } })
            return { violations: alias.user?.tosViolations ?? 0, banned: false, alreadyTakenDown: true }
        }

        // Atomically increment violations on the user. alias.userId is null for an
        // org-owned alias whose creating user was deleted (userId SetNull) — no
        // individual to strike in that case.
        if (!alias.userId) {
            return { violations: 0, banned: false }
        }
        return AdminService._applyViolationStrike(alias.userId)
    }

    static async sendWarningEmail(userId: string, reason: string) {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { email: true, tosViolations: true },
        })

        if (!user?.email) return

        try {
            const { error } = await getResend().emails.send({
                from: SYSTEM_EMAIL_FROM,
                to: user.email,
                subject: "Policy Warning - anon.li",
                react: AbuseWarningEmail({ reason }),
            })
            if (error) logger.error("Failed to send warning email", error, { userId })
        } catch (error) {
            logger.error("Failed to send warning email", error)
        }
    }

    static async banUser(userId: string, options: BanOptions) {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                email: true,
                banned: true,
                banAliasCreation: true,
                banFileUpload: true,
                banReason: true,
                isAdmin: true,
            },
        })

        if (!user) {
            throw new NotFoundError("User not found")
        }
        if (user.isAdmin) {
            throw new ForbiddenError("Cannot ban an admin account. Revoke admin access first.")
        }

        // OR-merge new flags with existing to avoid overwriting existing bans
        await prisma.user.update({
            where: { id: userId },
            data: {
                banned: user.banned || (options.full ?? false),
                banAliasCreation: user.banAliasCreation || (options.aliasCreation ?? false),
                banFileUpload: user.banFileUpload || (options.fileUpload ?? false),
                banReason: options.reason || user.banReason,
            },
        })

        return { success: true }
    }

    static async unbanUser(userId: string, resetStrikes: boolean = false) {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true },
        })

        if (!user) {
            throw new NotFoundError("User not found")
        }

        await prisma.user.update({
            where: { id: userId },
            data: {
                banned: false,
                banAliasCreation: false,
                banFileUpload: false,
                banReason: null,
                ...(resetStrikes && { tosViolations: 0 }),
            },
        })

        return { success: true }
    }

    static async deleteUser(userId: string) {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true },
        })

        if (!user) {
            throw new NotFoundError("User not found")
        }

        const { DeletionService } = await import("@/lib/services/deletion")
        const requestId = await DeletionService.requestDeletion(userId)

        return { success: true, requestId }
    }

    static async deleteAlias(aliasId: string) {
        const alias = await prisma.alias.findUnique({
            where: { id: aliasId },
            select: { id: true },
        })

        if (!alias) {
            throw new NotFoundError("Alias not found")
        }

        await prisma.alias.delete({
            where: { id: aliasId },
        })

        return { success: true }
    }

    static async hardDeleteDrop(dropId: string) {
        const drop = await prisma.drop.findUnique({
            where: { id: dropId },
            select: { id: true },
        })

        if (!drop) {
            throw new NotFoundError("Drop not found")
        }

        // Claim first so a losing concurrent deletion neither releases quota nor
        // enqueues/deletes storage that it does not own.
        const claim = await deleteDropFilesAndReleaseQuota(dropId)
        for (const file of claim.files) {
            if (file.s3UploadId) {
                await abortMultipartUpload(file.storageKey, file.s3UploadId).catch(() => undefined)
            }
        }
        const storageKeys = claim.files.map((file) => file.storageKey)
        if (storageKeys.length > 0) {
            await prisma.orphanedFile.createMany({
                data: storageKeys.map((key) => ({ storageKey: key })),
            })
        }

        await prisma.drop.deleteMany({ where: { id: dropId } })

        return { success: true, filesDeleted: claim.deletedFiles }
    }

    static async resolveReport(
        reportId: string,
        status: "reviewed" | "resolved" | "dismissed",
        notes: string,
        actionTaken: string | null,
        adminId: string,
    ) {
        const report = await prisma.abuseReport.findUnique({
            where: { id: reportId },
            select: { id: true },
        })

        if (!report) {
            throw new NotFoundError("Report not found")
        }

        await prisma.abuseReport.update({
            where: { id: reportId },
            data: {
                status,
                reviewNotes: notes,
                actionTaken,
                reviewedAt: new Date(),
                reviewedBy: adminId,
            },
        })

        return { success: true }
    }

    static async notifyReporter(reportId: string, status: string) {
        const report = await prisma.abuseReport.findUnique({
            where: { id: reportId },
            select: { contactEmail: true },
        })

        if (!report?.contactEmail) return

        try {
            const { error } = await getResend().emails.send({
                from: SYSTEM_EMAIL_FROM,
                to: report.contactEmail,
                subject:
                    status === "resolved"
                        ? "Your abuse report has been resolved"
                        : "Your abuse report has been reviewed",
                react: ReportResolvedEmail({ status }),
            })
            if (error) logger.error("Failed to send reporter notification email", error, { reportId })
        } catch (error) {
            logger.error("Failed to send reporter notification email", error)
        }
    }

    static async listDomains(filters: DomainFilters = {}) {
        const { search, page = 1, limit = 50, verified, userId } = filters
        const skip = (page - 1) * limit

        const where: Prisma.DomainWhereInput = {}

        if (verified !== undefined) where.verified = verified
        if (userId) where.userId = userId
        if (search) {
            where.domain = { contains: search, mode: "insensitive" }
        }

        const [domains, total] = await Promise.all([
            prisma.domain.findMany({
                where,
                include: {
                    user: { select: { id: true, email: true, name: true } },
                },
                orderBy: { createdAt: "desc" },
                skip,
                take: limit,
            }),
            prisma.domain.count({ where }),
        ])

        // Batch alias count query instead of N+1
        const domainNames = domains.map((d) => d.domain)
        const aliasCounts = await prisma.alias.groupBy({
            by: ["domain"],
            where: { domain: { in: domainNames } },
            _count: { domain: true },
        })

        const countsMap = new Map<string, number>()
        aliasCounts.forEach((ac) => {
            countsMap.set(ac.domain, ac._count.domain)
        })

        const domainsWithCounts = domains.map((domain) => ({
            ...domain,
            aliasCount: countsMap.get(domain.domain) ?? 0,
        }))

        return {
            domains: domainsWithCounts,
            total,
            page,
            totalPages: Math.ceil(total / limit),
        }
    }

    static async deleteDomain(domainId: string) {
        const domain = await prisma.domain.findUnique({
            where: { id: domainId },
            select: { id: true, domain: true, userId: true, organizationId: true },
        })

        if (!domain) {
            throw new NotFoundError("Domain not found")
        }

        // Alias.domain is a plain string (no FK), so the domain's aliases must be
        // removed explicitly — scoped to the domain's owner, atomically with the
        // domain row (mirrors DomainService.deleteDomain).
        const ownerFilter = domain.organizationId
            ? { organizationId: domain.organizationId }
            : { userId: domain.userId, organizationId: null }
        const [aliasResult] = await prisma.$transaction([
            prisma.alias.deleteMany({ where: { domain: domain.domain, ...ownerFilter } }),
            prisma.domain.delete({ where: { id: domainId } }),
        ])

        return { success: true, domain: domain.domain, aliasesDeleted: aliasResult.count }
    }

    static async forceVerifyDomain(domainId: string) {
        const domain = await prisma.domain.findUnique({
            where: { id: domainId },
            select: { id: true, domain: true },
        })

        if (!domain) {
            throw new NotFoundError("Domain not found")
        }

        // The partial unique index "domains_domain_verified_key" allows one
        // verified row per name. DomainService.verifyDomain supersedes another
        // owner's verified claim only on fresh DNS proof; an admin force-verify
        // carries no such proof, so it refuses instead of silently revoking the
        // other owner (and deactivating their aliases).
        const conflict = await prisma.domain.findFirst({
            where: { domain: domain.domain, verified: true, id: { not: domainId } },
            select: {
                id: true,
                user: { select: { email: true } },
                organization: { select: { name: true } },
            },
        })
        if (conflict) {
            const owner = conflict.organization
                ? `organization "${conflict.organization.name}"`
                : (conflict.user?.email ?? "another owner")
            throw new ConflictError(
                `${domain.domain} is already verified by ${owner} (domain ${conflict.id}). Delete that claim first, or let the rightful owner re-verify via DNS.`,
            )
        }

        try {
            await prisma.domain.update({
                where: { id: domainId },
                data: {
                    verified: true,
                    ownershipVerified: true,
                    mxVerified: true,
                    spfVerified: true,
                    dnsVerified: true,
                    dkimVerified: true,
                    unverifiedAt: null,
                },
            })
        } catch (error) {
            // Lost a race with another owner's verification on the partial index.
            if ((error as { code?: unknown } | null)?.code === "P2002") {
                throw new ConflictError(
                    `${domain.domain} was just verified by another owner. Reload and review the conflict.`,
                )
            }
            throw error
        }

        return { success: true }
    }

    static async deleteRecipient(recipientId: string) {
        const recipient = await prisma.recipient.findUnique({
            where: { id: recipientId },
            select: { id: true, email: true, isDefault: true },
        })

        if (!recipient) {
            throw new NotFoundError("Recipient not found")
        }

        // Same safety rules as RecipientService.deleteRecipient: never remove
        // the owner's default recipient, and never strand aliases. An alias is
        // stranded when it still uses this recipient as its legacy single
        // recipient, or when this is its only routing recipient
        // (AliasRecipient rows cascade with the recipient).
        if (recipient.isDefault) {
            throw new ValidationError(
                "Cannot delete a default recipient. Set another recipient as the owner's default first.",
            )
        }

        const strandedAliases = await prisma.alias.count({
            where: {
                OR: [
                    { recipientId },
                    {
                        aliasRecipients: { some: { recipientId } },
                        NOT: { aliasRecipients: { some: { recipientId: { not: recipientId } } } },
                    },
                ],
            },
        })
        if (strandedAliases > 0) {
            throw new ValidationError(
                `Cannot delete recipient: ${strandedAliases} alias(es) forward only to it. Reassign or delete those aliases first.`,
            )
        }

        // Domain.catchAllRecipientId is a plain column (no FK) — clear it so
        // catch-all routing doesn't point at a deleted recipient.
        const [catchAll] = await prisma.$transaction([
            prisma.domain.updateMany({
                where: { catchAllRecipientId: recipientId },
                data: { catchAllRecipientId: null },
            }),
            prisma.recipient.delete({ where: { id: recipientId } }),
        ])

        return { success: true, catchAllDomainsCleared: catchAll.count }
    }

    static async revokeApiKey(keyId: string) {
        const apiKey = await prisma.apiKey.findUnique({
            where: { id: keyId },
            select: { id: true, keyPrefix: true, userId: true },
        })

        if (!apiKey) {
            throw new NotFoundError("API key not found")
        }

        await prisma.apiKey.delete({ where: { id: keyId } })

        return { success: true }
    }

    static async restoreDrop(dropId: string) {
        const drop = await prisma.drop.findUnique({
            where: { id: dropId },
            select: { id: true, takenDown: true, userId: true, disabled: true, disabledAt: true, takenDownAt: true },
        })

        if (!drop) {
            throw new NotFoundError("Drop not found")
        }

        if (!drop.takenDown) {
            throw new ValidationError("Drop is not taken down")
        }

        // Legacy takedowns also wrote disabled/disabledAt in the same update.
        // A disable stamped within 2s of the takedown is that write, not the
        // owner's — clear it too, or the restored drop would stay dead.
        const legacyTakedownDisable =
            drop.disabled &&
            drop.disabledAt !== null &&
            drop.takenDownAt !== null &&
            Math.abs(drop.disabledAt.getTime() - drop.takenDownAt.getTime()) <= LEGACY_TAKEDOWN_DISABLE_WINDOW_MS

        await prisma.$transaction(async (tx) => {
            // Conditional on `takenDown: true` so two concurrent restores can't
            // both decrement the owner's strike count.
            const { count } = await tx.drop.updateMany({
                where: { id: dropId, takenDown: true },
                // Reverse only the takedown; `disabled` is the owner's own
                // revocation and is no longer touched by takedownDrop.
                data: {
                    takenDown: false,
                    takedownReason: null,
                    takenDownAt: null,
                    ...(legacyTakedownDisable ? { disabled: false, disabledAt: null } : {}),
                },
            })
            if (count !== 1) {
                throw new ValidationError("Drop is not taken down")
            }

            // Decrement strikes on the user (clamp to >= 0)
            if (drop.userId) {
                await tx.$executeRaw`
                    UPDATE "users"
                    SET "tosViolations" = GREATEST("tosViolations" - 1, 0)
                    WHERE "id" = ${drop.userId}
                `
            }
        })

        return { success: true }
    }

    static async processDeletionRequest(requestId: string) {
        const request = await prisma.deletionRequest.findUnique({
            where: { id: requestId },
            select: { id: true },
        })

        if (!request) {
            throw new NotFoundError("Deletion request not found")
        }

        // No "already completed" rejection: a finished request has its row deleted
        // by completeDeletion, so the only rows that exist here are retryable
        // ("pending" or "active_systems_deleted"). Both are safe to re-run.
        const { DeletionService } = await import("@/lib/services/deletion")
        await DeletionService.processDeletion(requestId)
        await DeletionService.completeDeletion(requestId)

        return { success: true }
    }

    static async cleanupOrphanedFiles() {
        const { DropCleanupService } = await import("@/lib/services/drop/cleanup")
        return DropCleanupService.cleanupOrphanedFiles(false)
    }

    static async toggleAliasActive(aliasId: string, active: boolean) {
        const alias = await prisma.alias.findUnique({
            where: { id: aliasId },
            select: { id: true, email: true, userId: true },
        })

        if (!alias) {
            throw new NotFoundError("Alias not found")
        }

        if (!active) {
            await prisma.alias.update({ where: { id: aliasId }, data: { active } })
            return { success: true, restoredTakedown: false }
        }

        // Admin re-activation is the alias takedown restore: clear the marker
        // (so a future takedown counts as a new strike) and remove the strike,
        // mirroring restoreDrop/restoreForm. The conditional updateMany makes
        // the strike decrement happen only when THIS call cleared a takedown.
        const restoredTakedown = await prisma.$transaction(async (tx) => {
            const { count } = await tx.alias.updateMany({
                where: { id: aliasId, takenDownAt: { not: null } },
                data: { active: true, takenDownAt: null },
            })
            if (count === 0) {
                await tx.alias.update({ where: { id: aliasId }, data: { active: true } })
                return false
            }
            if (alias.userId) {
                await tx.$executeRaw`
                    UPDATE "users"
                    SET "tosViolations" = GREATEST("tosViolations" - 1, 0)
                    WHERE "id" = ${alias.userId}
                `
            }
            return true
        })

        return { success: true, restoredTakedown }
    }

    static async getReportWithContext(reportId: string) {
        const rawReport = await prisma.abuseReport.findUnique({
            where: { id: reportId },
        })

        if (!rawReport) {
            throw new NotFoundError("Report not found")
        }

        // Decrypt decryption key if it was encrypted
        const report =
            rawReport.decryptionKey && rawReport.decryptionKeyEncrypted
                ? { ...rawReport, decryptionKey: safeDecryptReportKey(rawReport.decryptionKey) }
                : rawReport

        let drop: {
            id: string
            disabled: boolean
            takenDown: boolean
            takedownReason: string | null
            customKey: boolean
            downloads: number
            maxDownloads: number | null
            expiresAt: Date | null
            uploadComplete: boolean
            createdAt: Date
            fileCount: number
            totalSize: number
            user: {
                id: string
                email: string
                tosViolations: number
                banned: boolean
                banAliasCreation: boolean
                banFileUpload: boolean
                isAdmin: boolean
            } | null
        } | null = null

        let alias = null
        let form: {
            id: string
            title: string
            active: boolean
            disabledByUser: boolean
            takenDown: boolean
            takedownReason: string | null
            customKey: boolean
            allowFileUploads: boolean
            submissionsCount: number
            maxSubmissions: number | null
            closesAt: Date | null
            createdAt: Date
            user: {
                id: string
                email: string
                tosViolations: number
                banned: boolean
                banAliasCreation: boolean
                banFileUpload: boolean
                isAdmin: boolean
            } | null
        } | null = null

        if (report.serviceType === "drop") {
            const dropData = await prisma.drop.findUnique({
                where: { id: report.resourceId },
                select: {
                    id: true,
                    disabled: true,
                    takenDown: true,
                    takedownReason: true,
                    customKey: true,
                    downloads: true,
                    maxDownloads: true,
                    expiresAt: true,
                    uploadComplete: true,
                    createdAt: true,
                    user: {
                        select: {
                            id: true,
                            email: true,
                            tosViolations: true,
                            banned: true,
                            banAliasCreation: true,
                            banFileUpload: true,
                            isAdmin: true,
                        },
                    },
                    files: { select: { size: true } },
                },
            })

            if (dropData) {
                const fileCount = dropData.files.length
                const totalSize = dropData.files.reduce((sum, f) => sum + f.size, BigInt(0))
                drop = {
                    id: dropData.id,
                    disabled: dropData.disabled,
                    takenDown: dropData.takenDown,
                    takedownReason: dropData.takedownReason,
                    customKey: dropData.customKey,
                    downloads: dropData.downloads,
                    maxDownloads: dropData.maxDownloads,
                    expiresAt: dropData.expiresAt,
                    uploadComplete: dropData.uploadComplete,
                    createdAt: dropData.createdAt,
                    user: dropData.user,
                    fileCount,
                    totalSize: Number(totalSize),
                }
            }
        } else if (report.serviceType === "alias") {
            alias = await prisma.alias.findFirst({
                where: { email: report.resourceId },
                select: {
                    id: true,
                    email: true,
                    active: true,
                    takenDownAt: true,
                    emailsReceived: true,
                    emailsBlocked: true,
                    createdAt: true,
                    user: {
                        select: {
                            id: true,
                            email: true,
                            tosViolations: true,
                            banned: true,
                            banAliasCreation: true,
                            isAdmin: true,
                        },
                    },
                },
            })
        } else if (report.serviceType === "form") {
            form = await prisma.form.findUnique({
                where: { id: report.resourceId },
                select: {
                    id: true,
                    title: true,
                    active: true,
                    disabledByUser: true,
                    takenDown: true,
                    takedownReason: true,
                    customKey: true,
                    allowFileUploads: true,
                    submissionsCount: true,
                    maxSubmissions: true,
                    closesAt: true,
                    createdAt: true,
                    user: {
                        select: {
                            id: true,
                            email: true,
                            tosViolations: true,
                            banned: true,
                            banAliasCreation: true,
                            banFileUpload: true,
                            isAdmin: true,
                        },
                    },
                },
            })
        }

        const [previousReports, totalPreviousReports] = await Promise.all([
            prisma.abuseReport.findMany({
                where: { resourceId: report.resourceId, id: { not: reportId } },
                select: { id: true, status: true, reason: true, createdAt: true, actionTaken: true },
                orderBy: { createdAt: "desc" },
                take: 20,
            }),
            prisma.abuseReport.count({
                where: { resourceId: report.resourceId, id: { not: reportId } },
            }),
        ])

        return {
            report,
            drop,
            alias,
            form,
            previousReports: { count: totalPreviousReports, recent: previousReports },
        }
    }

    /**
     * Returns the userId that owns a drop or alias resource — used when taking action
     * (warning, ban) in response to an abuse report.
     */
    static async getResourceOwnerUserId(serviceType: string, resourceId: string): Promise<string | null> {
        if (serviceType === "drop") {
            const drop = await prisma.drop.findUnique({
                where: { id: resourceId },
                select: { userId: true },
            })
            return drop?.userId ?? null
        } else if (serviceType === "alias") {
            const alias = await prisma.alias.findFirst({
                where: { email: resourceId },
                select: { userId: true },
            })
            return alias?.userId ?? null
        } else if (serviceType === "form") {
            const form = await prisma.form.findUnique({
                where: { id: resourceId },
                select: { userId: true },
            })
            return form?.userId ?? null
        }
        return null
    }

    static async getReservedAliases(defaults: string[]): Promise<string[]> {
        const reserved = await prisma.reservedAlias.findMany({
            select: { alias: true },
            orderBy: { alias: "asc" },
        })

        if (reserved.length === 0) {
            await prisma.reservedAlias.createMany({
                data: defaults.map((alias) => ({ alias })),
                skipDuplicates: true,
            })
            return [...defaults].sort()
        }

        return reserved.map((r) => r.alias)
    }

    static async updateReservedAliases(aliases: string[]): Promise<string[]> {
        const normalized = aliases
            .map((a) => a.toLowerCase().trim())
            .filter((a) => a.length > 0 && /^[a-z0-9._-]+$/.test(a))

        await prisma.$transaction(async (tx) => {
            await tx.reservedAlias.deleteMany({})
            if (normalized.length > 0) {
                await tx.reservedAlias.createMany({
                    data: normalized.map((alias) => ({ alias })),
                })
            }
        })

        // Drop this instance's cached list so the change applies immediately
        // here (other instances pick it up within the cache TTL).
        const { clearReservedAliasCache } = await import("@/lib/services/alias")
        clearReservedAliasCache()

        return normalized.sort()
    }

    // ========================================================================
    // Organization Management
    // ========================================================================

    static async suspendOrganization(organizationId: string, reason: string) {
        const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } })
        if (!org) throw new NotFoundError("Organization not found")
        await prisma.organization.update({
            where: { id: organizationId },
            data: { suspendedAt: new Date(), suspendedReason: reason },
        })
        return { success: true }
    }

    static async unsuspendOrganization(organizationId: string) {
        const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } })
        if (!org) throw new NotFoundError("Organization not found")
        await prisma.organization.update({
            where: { id: organizationId },
            data: { suspendedAt: null, suspendedReason: null },
        })
        return { success: true }
    }

    static async deleteOrganization(organizationId: string) {
        const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } })
        if (!org) throw new NotFoundError("Organization not found")

        // Stop billing first: the org's Subscription rows cascade with the org,
        // which would otherwise leave Stripe charging a deleted team. Throws
        // (and nothing is deleted) if a cancellation can't be confirmed.
        const { DeletionService } = await import("@/lib/services/deletion")
        await DeletionService.cancelOrganizationStripeSubscriptions(organizationId)

        // Enqueue R2 blob cleanup for org-owned drops BEFORE the cascade delete
        // removes their DropFile rows (Drop.organization is onDelete: Cascade),
        // otherwise the blobs orphan with no OrphanedFile record to reap them.
        const orgDrops = await prisma.drop.findMany({
            where: { organizationId },
            select: { id: true },
        })
        const claimedFiles: ClaimedDropFile[] = []
        for (const drop of orgDrops) {
            const claim = await deleteDropFilesAndReleaseQuota(drop.id)
            claimedFiles.push(...claim.files)
        }
        for (const file of claimedFiles) {
            if (file.s3UploadId) {
                await abortMultipartUpload(file.storageKey, file.s3UploadId).catch(() => undefined)
            }
        }
        const storageKeys = claimedFiles.map((file) => file.storageKey)
        if (storageKeys.length > 0) {
            await prisma.orphanedFile.createMany({ data: storageKeys.map((key) => ({ storageKey: key })) })
        }

        await prisma.organization.delete({ where: { id: organizationId } })
        return { success: true, orphanedFiles: storageKeys.length }
    }

    static async setOrgEnforce2FA(organizationId: string, enforce: boolean) {
        const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } })
        if (!org) throw new NotFoundError("Organization not found")
        await prisma.organization.update({ where: { id: organizationId }, data: { enforce2FA: enforce } })
        return { success: true }
    }

    static async recommendOrgKeyRotation(organizationId: string) {
        const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } })
        if (!org) throw new NotFoundError("Organization not found")
        await prisma.organization.update({
            where: { id: organizationId },
            data: { keyRotationRecommendedAt: new Date() },
        })
        return { success: true }
    }

    static async removeOrgMember(organizationId: string, userId: string) {
        const member = await prisma.member.findUnique({
            where: { organizationId_userId: { organizationId, userId } },
            select: { id: true, role: true },
        })
        if (!member) throw new NotFoundError("Member not found")
        if (member.role === "owner") {
            const ownerCount = await prisma.member.count({ where: { organizationId, role: "owner" } })
            if (ownerCount <= 1) throw new ValidationError("Cannot remove the only owner of an organization")
        }
        // Drop the member, their wrapped org-vault key and org API keys, and flag
        // key rotation (soft revocation, mirroring the dashboard remove-member flow).
        await prisma.$transaction([
            prisma.member.delete({ where: { organizationId_userId: { organizationId, userId } } }),
            prisma.organizationMemberKey.deleteMany({ where: { organizationId, userId } }),
            prisma.apiKey.deleteMany({ where: { organizationId, userId } }),
            prisma.organization.update({
                where: { id: organizationId },
                data: { keyRotationRecommendedAt: new Date() },
            }),
        ])
        return { success: true, role: member.role }
    }

    static async updateOrgMemberRole(organizationId: string, userId: string, role: "owner" | "admin" | "member") {
        const member = await prisma.member.findUnique({
            where: { organizationId_userId: { organizationId, userId } },
            select: { id: true, role: true },
        })
        if (!member) throw new NotFoundError("Member not found")
        if (member.role === "owner" && role !== "owner") {
            const ownerCount = await prisma.member.count({ where: { organizationId, role: "owner" } })
            if (ownerCount <= 1) throw new ValidationError("Cannot demote the only owner of an organization")
        }
        await prisma.member.update({
            where: { organizationId_userId: { organizationId, userId } },
            data: { role },
        })
        return { success: true, previousRole: member.role }
    }

    static async cancelOrgInvitation(invitationId: string) {
        const invitation = await prisma.invitation.findUnique({
            where: { id: invitationId },
            select: { id: true, organizationId: true },
        })
        if (!invitation) throw new NotFoundError("Invitation not found")
        await prisma.invitation.update({ where: { id: invitationId }, data: { status: "canceled" } })
        return { success: true, organizationId: invitation.organizationId }
    }

    // ========================================================================
    // User Account Editing
    // ========================================================================

    static async setUserAdmin(userId: string, isAdmin: boolean) {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
        if (!user) throw new NotFoundError("User not found")
        await prisma.user.update({ where: { id: userId }, data: { isAdmin } })
        return { success: true }
    }

    static async setUserStorageLimit(userId: string, storageLimit: bigint) {
        if (storageLimit < BigInt(0)) throw new ValidationError("Storage limit cannot be negative")
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
        if (!user) throw new NotFoundError("User not found")
        await prisma.user.update({ where: { id: userId }, data: { storageLimit } })
        return { success: true }
    }

    static async resetUser2FA(userId: string) {
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
        if (!user) throw new NotFoundError("User not found")
        await prisma.$transaction([
            prisma.twoFactor.deleteMany({ where: { userId } }),
            prisma.user.update({ where: { id: userId }, data: { twoFactorEnabled: false } }),
        ])
        return { success: true }
    }

    static async setUserStrikes(userId: string, value: number) {
        if (value < 0) throw new ValidationError("Strike count cannot be negative")
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
        if (!user) throw new NotFoundError("User not found")
        // Same rule as _applyViolationStrike: reaching 3 strikes is a full ban.
        // Lowering strikes never lifts an existing ban (use unban for that).
        const autoBan = value >= AUTO_BAN_STRIKES
        const result = await prisma.$queryRaw<{ banned: boolean }[]>`
            UPDATE "users"
            SET "tosViolations" = ${value},
                "banned" = CASE WHEN ${autoBan} THEN true ELSE "banned" END,
                "banReason" = CASE WHEN ${autoBan} AND "banned" = false
                    THEN 'Automatic ban: 3 ToS violations reached'
                    ELSE "banReason" END
            WHERE "id" = ${userId}
            RETURNING "banned"
        `
        return { success: true, banned: result[0]?.banned ?? false }
    }

    // ========================================================================
    // OAuth / MCP Applications
    // ========================================================================

    static async setOauthAppDisabled(appId: string, disabled: boolean) {
        const app = await prisma.oauthClient.findUnique({ where: { id: appId }, select: { id: true, clientId: true } })
        if (!app) throw new NotFoundError("Application not found")
        if (disabled) {
            // Disabling cuts off every grant. JWT access tokens are rejected
            // immediately by the MCP endpoint's per-request grant check, refresh
            // tokens are revoked so no new ones can be minted, and stored opaque
            // access tokens are dropped. Consents are deleted too: users must
            // reconnect after a re-enable anyway (their refresh tokens are gone),
            // and without a consent no JWT issued before the disable (≤ 1 h
            // lifetime) can come back to life when the client is re-enabled —
            // the MCP grant check requires a consent older than the token.
            await prisma.$transaction([
                prisma.oauthClient.update({ where: { id: appId }, data: { disabled } }),
                prisma.oauthRefreshToken.updateMany({
                    where: { clientId: app.clientId, revoked: null },
                    data: { revoked: new Date() },
                }),
                prisma.oauthAccessToken.deleteMany({ where: { clientId: app.clientId } }),
                prisma.oauthConsent.deleteMany({ where: { clientId: app.clientId } }),
            ])
        } else {
            await prisma.oauthClient.update({ where: { id: appId }, data: { disabled } })
        }
        return { success: true }
    }

    static async deleteOauthApp(appId: string) {
        const app = await prisma.oauthClient.findUnique({
            where: { id: appId },
            select: { id: true, clientDiscoveryId: true },
        })
        if (!app) throw new NotFoundError("Application not found")
        // A Client ID Metadata Document client is re-registered from its
        // metadata URL on its next authorization request, so deleting it would
        // not keep it out; disabling does.
        if (app.clientDiscoveryId) {
            throw new ValidationError(
                "Client ID Metadata Document clients are re-registered automatically — disable this application instead of deleting it",
            )
        }
        // Refresh/access tokens, consents and resource links reference the
        // client by clientId with ON DELETE CASCADE.
        await prisma.oauthClient.delete({ where: { id: appId } })
        return { success: true }
    }

    // ========================================================================
    // Form Management (parity with Drops)
    // ========================================================================

    static async toggleFormActive(formId: string, active: boolean) {
        const form = await prisma.form.findUnique({ where: { id: formId }, select: { id: true, takenDown: true } })
        if (!form) throw new NotFoundError("Form not found")
        if (form.takenDown) throw new ValidationError("Restore the form before changing its active state")
        await prisma.form.update({ where: { id: formId }, data: { active } })
        return { success: true }
    }

    static async hardDeleteForm(formId: string) {
        const form = await prisma.form.findUnique({
            where: { id: formId },
            select: { id: true, submissions: { select: { attachedDropId: true } } },
        })
        if (!form) throw new NotFoundError("Form not found")

        // Submission rows cascade with the form, but their attached drops (file
        // uploads) are SetNull and would orphan — hard-delete each so its files,
        // OrphanedFile records, and the owner's storage quota are handled.
        const attachedDropIds = form.submissions.map((s) => s.attachedDropId).filter((id): id is string => Boolean(id))
        for (const dropId of attachedDropIds) {
            await this.hardDeleteDrop(dropId)
        }

        // Delete the form — submissions, owner key, and upload tokens cascade.
        await prisma.form.delete({ where: { id: formId } })
        return { success: true, attachedDropsDeleted: attachedDropIds.length }
    }

    /**
     * Activate a paid crypto invoice that was held for review because a live
     * Stripe subscription conflicted. Support confirms the card subscription is
     * handled (canceled or set to cancel) before using this, so the conflict
     * check is skipped; every other activation invariant still applies.
     */
    static async activateHeldCryptoPayment(paymentId: string) {
        const { CRYPTO_NEEDS_REVIEW_STATUS } = await import("@/lib/billing/crypto-payment-status")
        const payment = await prisma.cryptoPayment.findUnique({
            where: { id: paymentId },
            select: {
                id: true,
                userId: true,
                orderId: true,
                product: true,
                tier: true,
                planPriceId: true,
                priceAmount: true,
                status: true,
            },
        })
        if (!payment) {
            throw new NotFoundError("Crypto payment not found")
        }
        if (payment.status !== CRYPTO_NEEDS_REVIEW_STATUS) {
            throw new ValidationError("Only payments held for review can be activated")
        }

        const { activateCryptoPayment } = await import("@/lib/services/billing/crypto-activation")
        const outcome = await activateCryptoPayment(payment, { status: "finished" }, { ignoreConflict: true })
        if (outcome.kind !== "activated") {
            throw new ValidationError("The payment changed state and could not be activated")
        }
        const { flushPostHog } = await import("@/lib/analytics/posthog.server")
        await flushPostHog()
        return { userId: payment.userId, orderId: payment.orderId, periodEnd: outcome.periodEnd }
    }
}
