import "server-only"

import type { Prisma } from "@prisma/client"

import { PLAN_ENTITLEMENTS } from "@/config/plans"
import { resolveTierForProduct } from "@/lib/billing/subscription-entitlement"
import { DAY_MS } from "@/lib/constants"
import { getOrgAdminEmails } from "@/lib/data/organization"
import { sendFormRetentionNoticeEmail } from "@/lib/email/send"
import { prisma } from "@/lib/prisma"
import { formRetentionDeadline } from "@/lib/services/billing/dunning"

import type { FormOwnerRef } from "./entitlements"

/**
 * Notice before a shorter plan deletes Form responses.
 *
 * A plan change can leave responses that are already older than the new limit.
 * They are deleted only after the owner was emailed, and not before the date in
 * that email. The audit log is the record of both events: a "cut" when a plan
 * change shortens retention, and a "notice" when the owner was told. Without
 * its notice entry a deletion waits for a new email.
 */
const CUT_ACTION = "form.retention_cut"
const NOTICE_ACTION = "form.retention_notice"

/** The grace period plus a week, in case the job that deletes does not run on time. */
const NOTICE_VALID_DAYS = 21

/**
 * Routine expiry deletes a response within a day of reaching the limit. One
 * this far past it (allowing for a missed run) was kept by a longer plan.
 */
const ROUTINE_DELAY_DAYS = 3

const LONGEST_RETENTION_DAYS = Math.max(...Object.values(PLAN_ENTITLEMENTS.form).map((tier) => tier.retentionDays))

type Plan = { product: string; tier: string }

type NoticeEntry = {
    /** The limit that applies from now on. */
    retentionDays: number
    /** Of a cut: the limit before it. */
    previousDays?: number
    /** Of a notice: the date in the email. */
    deleteFrom?: Date
}

function planRetentionDays(plan: Plan): number {
    const subscription = { ...plan, status: "active", currentPeriodEnd: null }
    return PLAN_ENTITLEMENTS.form[resolveTierForProduct({ subscriptions: [subscription] }, "form")].retentionDays
}

function entry(action: string, owner: FormOwnerRef, metadata: NoticeEntry) {
    return {
        action,
        actorId: "system",
        targetId: owner.organizationId ?? owner.userId,
        organizationId: owner.organizationId,
        metadata: JSON.stringify(metadata),
    }
}

/** Record that a subscription moves to a plan that keeps Form responses for less time. */
export async function recordRetentionCut(
    db: Pick<Prisma.TransactionClient, "auditLog">,
    owner: FormOwnerRef,
    from: Plan,
    to: Plan,
): Promise<void> {
    const retentionDays = planRetentionDays(to)
    const previousDays = planRetentionDays(from)
    if (retentionDays >= previousDays) return
    await db.auditLog.create({ data: entry(CUT_ACTION, owner, { retentionDays, previousDays }) })
}

/** Record that the owner was emailed: older responses are deleted from `deleteFrom`. */
export async function recordRetentionNotice(
    owner: FormOwnerRef,
    retentionDays: number,
    deleteFrom: Date,
): Promise<void> {
    await prisma.auditLog.create({ data: entry(NOTICE_ACTION, owner, { retentionDays, deleteFrom }) })
}

/**
 * Whether responses past the owner's limit may be deleted now. False while a
 * notice is running, and for responses a longer plan had kept, until their
 * owner was told: this sends that email. Throws when it could not be sent, so
 * the next run tries again and nothing is deleted meanwhile.
 */
export async function checkRetentionNotice(input: {
    owner: FormOwnerRef
    /** Recipient for a personal owner; a team's owners and admins are looked up. */
    email: string | null
    retentionDays: number
    oldestResponseAt: Date
    /** When billing recorded the end of a plan. */
    planEndings: (Date | null | undefined)[]
    now: number
}): Promise<boolean> {
    const { owner, retentionDays, now } = input
    const dueAt = input.oldestResponseAt.getTime() + retentionDays * DAY_MS
    // No plan change leads to the longest retention, and a notice that nothing
    // falls into is not worth sending.
    if (retentionDays >= LONGEST_RETENTION_DAYS || dueAt >= formRetentionDeadline(now).getTime()) return true

    const rows = await prisma.auditLog.findMany({
        where: {
            action: { in: [CUT_ACTION, NOTICE_ACTION] },
            targetId: owner.organizationId ?? owner.userId,
            createdAt: { gt: new Date(now - NOTICE_VALID_DAYS * DAY_MS) },
        },
        orderBy: { createdAt: "desc" },
        select: { action: true, metadata: true, createdAt: true },
    })
    const entries = rows.map((row) => ({
        action: row.action,
        at: row.createdAt.getTime(),
        ...(JSON.parse(row.metadata ?? "{}") as { retentionDays: number; previousDays: number; deleteFrom: string }),
    }))

    // A cut from a limit no longer than today's took nothing away that would be missed now.
    const cuts = entries.filter((e) => e.action === CUT_ACTION && e.previousDays > retentionDays)
    const lastCutAt = Math.max(0, ...input.planEndings.map((date) => date?.getTime() ?? 0), ...cuts.map((e) => e.at))
    // Only a notice for this very limit, sent after the last cut, covers what is due. Someone who
    // was told of a shorter one and then upgraded believes that the deletion was called off.
    const notice = entries.find(
        (e) => e.action === NOTICE_ACTION && e.retentionDays === retentionDays && e.at >= lastCutAt,
    )
    if (notice) return new Date(notice.deleteFrom).getTime() <= now

    const graceEnd = formRetentionDeadline(lastCutAt).getTime()
    const keptByLongerPlan = dueAt + ROUTINE_DELAY_DAYS * DAY_MS <= now || (graceEnd > now && dueAt < graceEnd)
    if (!keptByLongerPlan) return true

    const deleteFrom = formRetentionDeadline(now)
    const responses = await prisma.formSubmission.count({
        where: {
            createdAt: { lt: new Date(deleteFrom.getTime() - retentionDays * DAY_MS) },
            form: owner.organizationId
                ? { organizationId: owner.organizationId, deletedAt: null }
                : { userId: owner.userId, organizationId: null, deletedAt: null },
        },
    })
    // Only forms the owner already deleted are left.
    if (responses === 0) return true

    const emails = owner.organizationId
        ? await getOrgAdminEmails(owner.organizationId)
        : input.email
          ? [input.email]
          : []
    const sent = await Promise.all(
        emails.map((email) =>
            sendFormRetentionNoticeEmail(email, {
                responses,
                retentionDays,
                deleteFrom,
                team: owner.organizationId !== null,
            }),
        ),
    )
    if (sent.length > 0 && !sent.some((result) => result.success)) {
        throw new Error("Form retention notice could not be sent")
    }
    await recordRetentionNotice(owner, retentionDays, deleteFrom)
    return false
}
