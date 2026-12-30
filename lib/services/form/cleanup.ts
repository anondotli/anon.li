import "server-only"

/**
 * Form cleanup operations for cron jobs.
 *
 * - Purge submissions older than the form owner's plan retention window.
 * - Hard-delete soft-deleted forms after 7d grace (mirrors drop cleanup).
 */

import type { Prisma } from "@prisma/client"

import { PLAN_ENTITLEMENTS } from "@/config/plans"
import { orgScope, personalScope, type OwnerScope } from "@/lib/auth/ownership"
import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { DAY_MS } from "@/lib/constants"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import {
    formRetentionDeadline,
    isDunningSubscription,
    isWithinDunningWindow,
    recentDunningWhere,
} from "@/lib/services/billing/dunning"
import { DropService } from "@/lib/services/drop/service"

import { markAttachmentDropForReaping } from "./attachment-drop"
import { getFormOwnerEntitlements } from "./entitlements"
import { checkRetentionNotice } from "./retention-notice"

const logger = createLogger("FormCleanupService")
const BATCH_SIZE = 200

const GRACE_DAYS = 7
const USAGE_LEDGER_RETENTION_DAYS = 90

type SubmissionCleanupCandidate = {
    id: string
    formId: string
    createdAt: Date
    attachedDropId: string | null
}

type DeletedFormCleanupCandidate = {
    id: string
    // Nullable: org-owned forms whose creating user was deleted (userId SetNull).
    userId: string | null
    organizationId: string | null
    deletedAt: Date | null
    submissions: { id: string; attachedDropId: string | null }[]
}

type CleanupFormOwner = { userId: string | null; organizationId: string | null }

function cleanupScope(owner: CleanupFormOwner): OwnerScope | null {
    if (owner.organizationId) {
        // Internal cleanup principal; tenancy is established by organizationId.
        return orgScope(owner.userId ?? "form-cleanup", owner.organizationId, "owner")
    }
    return owner.userId ? personalScope(owner.userId) : null
}

/**
 * Paid retention a personal owner keeps while Stripe is still retrying a
 * failed payment (dunning, bounded by MAX_DUNNING_DAYS from the downgrade
 * marker): the subscription may recover, so responses must not be purged under
 * free retention in the meantime. Null when the owner is not in dunning.
 */
function dunningRetentionDays(
    user: {
        downgradedAt: Date | null
        subscriptions: { status: string; provider: string; tier: string; lossNotifiedAt: Date | null }[]
    } | null,
): number | null {
    if (!user || !isWithinDunningWindow(user.downgradedAt)) return null
    let best: number | null = null
    for (const subscription of user.subscriptions) {
        if (!isDunningSubscription(subscription)) continue
        if (subscription.tier !== "plus" && subscription.tier !== "pro") continue
        const days = PLAN_ENTITLEMENTS.form[subscription.tier].retentionDays
        best = best === null ? days : Math.max(best, days)
    }
    return best
}

/**
 * What decides whether a team's plan has really ended: its retention deadline,
 * and any subscription whose outcome is still open. Open means Stripe is
 * retrying the payment, or the paid period has passed without the row being
 * reconciled yet.
 */
function teamPlanStateSelect() {
    return {
        formRetentionGraceUntil: true,
        subscriptions: {
            where: {
                OR: [
                    recentDunningWhere(),
                    {
                        status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                        currentPeriodEnd: { lte: new Date(Date.now() - DAY_MS) },
                    },
                ],
            },
            select: { id: true },
            take: 1,
        },
    } satisfies Prisma.OrganizationSelect
}

type TeamPlanState = { formRetentionGraceUntil: Date | null; subscriptions?: { id: string }[] }

/** Whether a team may still get its plan back, or is inside the grace after losing it. */
function teamPlanMayReturn(team: TeamPlanState | null, now: number): boolean {
    if (!team) return false
    return (team.subscriptions?.length ?? 0) > 0 || (team.formRetentionGraceUntil?.getTime() ?? 0) > now
}

/**
 * Whether the owner's plan is still open: a team's plan may return, or a
 * personal one ran out and the billing job, which runs alongside this one, has
 * not handled it yet. Destructive cleanup must never win that race.
 */
function isPlanUnsettled(
    form: {
        organizationId: string | null
        organization: TeamPlanState | null
        user: {
            downgradedAt: Date | null
            referralPlusUntil: Date | null
            referralPlusLapseHandledAt: Date | null
            memberships?: { organization: TeamPlanState }[]
            subscriptions?: { status: string; currentPeriodEnd: Date | null }[]
        } | null
    },
    now: number,
): boolean {
    if (teamPlanMayReturn(form.organization, now)) return true
    const { user } = form
    if (form.organizationId || !user) return false
    if (user.memberships?.some((membership) => teamPlanMayReturn(membership.organization, now))) return true
    if (
        !user.downgradedAt &&
        user.subscriptions?.some(
            (subscription) =>
                (subscription.status === "active" || subscription.status === "trialing") &&
                subscription.currentPeriodEnd &&
                subscription.currentPeriodEnd.getTime() + DAY_MS <= now,
        )
    ) {
        return true
    }
    return Boolean(
        user.referralPlusUntil && user.referralPlusUntil.getTime() <= now && !user.referralPlusLapseHandledAt,
    )
}

export class FormCleanupService {
    /**
     * Quota enforcement only needs the current UTC calendar month. Keep a
     * conservative 90-day audit window, then erase owner identifiers so the
     * content-free ledger does not grow or retain deleted-account IDs forever.
     */
    static async cleanupOldUsageEvents(): Promise<{
        found: number
        deleted: number
        errors: string[]
    }> {
        const cutoff = new Date(Date.now() - USAGE_LEDGER_RETENTION_DAYS * DAY_MS)
        const found = await prisma.formUsageEvent.count({
            where: { createdAt: { lt: cutoff } },
        })
        if (found === 0) return { found, deleted: 0, errors: [] }

        const deleted = await prisma.formUsageEvent.deleteMany({
            where: { createdAt: { lt: cutoff } },
        })
        return { found, deleted: deleted.count, errors: [] }
    }

    /**
     * Purge submissions older than the owning user's plan retention window.
     * Attached drops are deleted via DropService (which reclaims storage quota).
     */
    static async cleanupExpiredSubmissions(): Promise<{
        found: number
        deleted: number
        errors: string[]
    }> {
        const errors: string[] = []
        let found = 0
        let deleted = 0

        // Group by form owner so we only resolve entitlements once per user.
        // The generous upper bound (all submissions older than the smallest
        // retention in any plan) keeps this pass cheap.
        const minRetentionDays = Math.min(
            PLAN_ENTITLEMENTS.form.free.retentionDays,
            PLAN_ENTITLEMENTS.form.plus.retentionDays,
            PLAN_ENTITLEMENTS.form.pro.retentionDays,
        )

        const candidateCutoff = new Date(Date.now() - minRetentionDays * DAY_MS)
        let lastSeen: { createdAt: Date; id: string } | null = null
        // Kept for the whole run: later batches hold newer responses, which no
        // longer show that a longer plan had kept the older ones.
        const heldOwners = new Set<string>()

        while (true) {
            const now = Date.now()
            const where: Prisma.FormSubmissionWhereInput = lastSeen
                ? {
                      AND: [
                          { createdAt: { lt: candidateCutoff } },
                          {
                              OR: [
                                  { createdAt: { gt: lastSeen.createdAt } },
                                  { createdAt: lastSeen.createdAt, id: { gt: lastSeen.id } },
                              ],
                          },
                      ],
                  }
                : { createdAt: { lt: candidateCutoff } }
            const candidates: SubmissionCleanupCandidate[] = await prisma.formSubmission.findMany({
                where,
                select: {
                    id: true,
                    formId: true,
                    createdAt: true,
                    attachedDropId: true,
                },
                take: BATCH_SIZE,
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            })

            if (candidates.length === 0) break
            found += candidates.length
            const latestCandidate = candidates[candidates.length - 1]
            if (latestCandidate) {
                lastSeen = { createdAt: latestCandidate.createdAt, id: latestCandidate.id }
            }

            const formIds = Array.from(new Set(candidates.map((c) => c.formId)))
            const forms = await prisma.form.findMany({
                where: { id: { in: formIds } },
                select: {
                    id: true,
                    userId: true,
                    organizationId: true,
                    user: {
                        select: {
                            email: true,
                            downgradedAt: true,
                            referralPlusUntil: true,
                            referralPlusLapseHandledAt: true,
                            // Members inherit their teams' plans on personal forms.
                            memberships: { select: { organization: { select: teamPlanStateSelect() } } },
                            subscriptions: {
                                where: {
                                    organizationId: null,
                                    product: { in: ["form", "bundle", "business"] },
                                    // past_due: a payment Stripe may still recover.
                                    status: { in: ["active", "trialing", "past_due"] },
                                },
                                select: {
                                    currentPeriodEnd: true,
                                    status: true,
                                    provider: true,
                                    tier: true,
                                    lossNotifiedAt: true,
                                },
                            },
                        },
                    },
                    organization: { select: teamPlanStateSelect() },
                },
            })
            const formById = new Map(forms.map((form) => [form.id, form]))
            const ownerByFormId = new Map(
                forms.map((form) => [
                    form.id,
                    {
                        userId: form.userId,
                        organizationId: form.organizationId,
                    },
                ]),
            )

            // Resolve retention per OWNER (org or user), deduped. An org-owned
            // form derives retention from the ORG plan — NOT the creator — so it
            // is never purged at 0 days when the creator left/was deleted (userId
            // NULL). Retention cleanup is destructive, so entitlement lookup
            // failures fail closed: that owner's submissions are skipped until a
            // later run can resolve the authoritative plan.
            const ownerKeyOf = (f: { userId: string | null; organizationId: string | null }) =>
                f.organizationId ? `org:${f.organizationId}` : `user:${f.userId ?? "null"}`
            const retentionByOwner = new Map<string, number>()
            for (const form of forms) {
                const key = ownerKeyOf(form)
                if (retentionByOwner.has(key) || heldOwners.has(key)) continue
                if (!form.organizationId && !form.userId) {
                    logger.warn("Skipping retention cleanup for ownerless form", { formId: form.id })
                    continue
                }
                if (isPlanUnsettled(form, now)) {
                    heldOwners.add(key)
                    continue
                }
                try {
                    const { limits, subscribed } = await getFormOwnerEntitlements({
                        userId: form.userId,
                        organizationId: form.organizationId,
                    })
                    if (form.organizationId && !subscribed && !form.organization?.formRetentionGraceUntil) {
                        logger.warn("Skipping retention cleanup until organization grace is established", {
                            organizationId: form.organizationId,
                        })
                        continue
                    }
                    // Personal owners in dunning keep their paid retention; an
                    // org form never inherits its creator's personal billing.
                    const dunningDays = form.organizationId ? null : dunningRetentionDays(form.user)
                    const retentionDays = Math.max(limits.retentionDays, dunningDays ?? 0)
                    const oldest = candidates.find((c) => {
                        const owner = ownerByFormId.get(c.formId)
                        return owner && ownerKeyOf(owner) === key
                    })
                    if (!oldest) continue
                    const mayDelete = await checkRetentionNotice({
                        owner: { userId: form.userId, organizationId: form.organizationId },
                        email: form.user?.email ?? null,
                        retentionDays,
                        oldestResponseAt: oldest.createdAt,
                        planEndings: form.organizationId
                            ? []
                            : [
                                  // Set from the first failed payment, before the plan has ended.
                                  dunningDays === null ? form.user?.downgradedAt : null,
                                  // Changes nothing for someone another plan still covers.
                                  retentionDays === PLAN_ENTITLEMENTS.form.free.retentionDays
                                      ? form.user?.referralPlusLapseHandledAt
                                      : null,
                              ],
                        now,
                    })
                    if (mayDelete) retentionByOwner.set(key, retentionDays)
                    else heldOwners.add(key)
                } catch (e) {
                    heldOwners.add(key)
                    logger.warn("Failed to resolve retention for form owner", { ownerKey: key, error: e })
                }
            }
            const retentionByFormId = new Map(
                forms.flatMap((form) => {
                    const retention = retentionByOwner.get(ownerKeyOf(form))
                    return retention === undefined ? [] : [[form.id, retention] as const]
                }),
            )

            const expired = candidates.filter((c) => {
                const form = formById.get(c.formId)
                if (!form) return false
                if (!form.organizationId && form.user?.downgradedAt) {
                    if (formRetentionDeadline(form.user.downgradedAt.getTime()).getTime() > now) return false
                }
                const retention = retentionByFormId.get(c.formId)
                if (retention === undefined) return false
                return now - c.createdAt.getTime() >= retention * DAY_MS
            })

            if (expired.length === 0) {
                if (candidates.length < BATCH_SIZE) break
                continue
            }

            for (const sub of expired) {
                try {
                    const owner = ownerByFormId.get(sub.formId)
                    if (!owner) {
                        logger.warn("Skipping submission cleanup without form owner", {
                            submissionId: sub.id,
                            formId: sub.formId,
                        })
                        continue
                    }
                    if (sub.attachedDropId) {
                        const ownerScope = cleanupScope(owner)
                        try {
                            if (!ownerScope) throw new Error("Form owner scope unavailable")
                            await DropService.deleteDrop(sub.attachedDropId, ownerScope)
                        } catch (e) {
                            // Compatibility with pre-tenant-inheritance org attachments.
                            if (owner.organizationId && owner.userId) {
                                try {
                                    await DropService.deleteDrop(sub.attachedDropId, personalScope(owner.userId))
                                } catch {
                                    logger.warn("Failed to delete attached drop during submission cleanup", {
                                        submissionId: sub.id,
                                        dropId: sub.attachedDropId,
                                        error: e,
                                    })
                                    await markAttachmentDropForReaping(sub.attachedDropId)
                                }
                            } else {
                                logger.warn("Failed to delete attached drop during submission cleanup", {
                                    submissionId: sub.id,
                                    dropId: sub.attachedDropId,
                                    error: e,
                                })
                                // Deleting the submission unlinks the drop; soft-delete so cleanup reaps it.
                                await markAttachmentDropForReaping(sub.attachedDropId)
                            }
                        }
                    }
                    await prisma.formSubmission.delete({ where: { id: sub.id } })
                    deleted++
                } catch (e) {
                    logger.error("Failed to delete expired submission", e, { submissionId: sub.id })
                    errors.push(sub.id)
                }
            }

            if (candidates.length < BATCH_SIZE) break
        }

        return { found, deleted, errors }
    }

    /**
     * Finish form deletions that were interrupted. FormService.deleteForm marks
     * the form deleted, removes its attachments and then the row; a form still
     * marked after GRACE_DAYS never got that far. Cascade removes submissions +
     * FormOwnerKey with the row.
     */
    static async cleanupDeletedForms(): Promise<{
        found: number
        deleted: number
        errors: string[]
    }> {
        const cutoff = new Date(Date.now() - GRACE_DAYS * DAY_MS)
        const errors: string[] = []
        let found = 0
        let deleted = 0
        let lastSeen: { deletedAt: Date; id: string } | null = null

        while (true) {
            const where: Prisma.FormWhereInput = lastSeen
                ? {
                      AND: [
                          { deletedAt: { lt: cutoff } },
                          {
                              OR: [
                                  { deletedAt: { gt: lastSeen.deletedAt } },
                                  { deletedAt: lastSeen.deletedAt, id: { gt: lastSeen.id } },
                              ],
                          },
                      ],
                  }
                : { deletedAt: { lt: cutoff } }
            const forms: DeletedFormCleanupCandidate[] = await prisma.form.findMany({
                where,
                select: {
                    id: true,
                    userId: true,
                    organizationId: true,
                    deletedAt: true,
                    submissions: { select: { id: true, attachedDropId: true } },
                },
                take: BATCH_SIZE,
                orderBy: [{ deletedAt: "asc" }, { id: "asc" }],
            })

            if (forms.length === 0) break
            found += forms.length
            const latestForm = forms[forms.length - 1]
            if (latestForm?.deletedAt) {
                lastSeen = { deletedAt: latestForm.deletedAt, id: latestForm.id }
            }

            for (const form of forms) {
                try {
                    const ownerScope = cleanupScope(form)
                    for (const sub of form.submissions) {
                        if (sub.attachedDropId) {
                            try {
                                if (!ownerScope) throw new Error("Form owner scope unavailable")
                                await DropService.deleteDrop(sub.attachedDropId, ownerScope)
                            } catch (e) {
                                if (form.organizationId && form.userId) {
                                    try {
                                        await DropService.deleteDrop(sub.attachedDropId, personalScope(form.userId))
                                    } catch {
                                        logger.warn("Failed to delete attached drop during form cleanup", {
                                            formId: form.id,
                                            dropId: sub.attachedDropId,
                                            error: e,
                                        })
                                        await markAttachmentDropForReaping(sub.attachedDropId)
                                    }
                                } else {
                                    logger.warn("Failed to delete attached drop during form cleanup", {
                                        formId: form.id,
                                        dropId: sub.attachedDropId,
                                        error: e,
                                    })
                                    // The form delete unlinks the drop; soft-delete so cleanup reaps it.
                                    await markAttachmentDropForReaping(sub.attachedDropId)
                                }
                            }
                        }
                    }
                    await prisma.form.delete({ where: { id: form.id } })
                    deleted++
                } catch (e) {
                    logger.error("Failed to hard-delete form", e, { formId: form.id })
                    errors.push(form.id)
                }
            }

            if (forms.length < BATCH_SIZE) break
        }

        return { found, deleted, errors }
    }
}
