import "server-only"

import { Prisma } from "@prisma/client"

import { PLAN_ENTITLEMENTS } from "@/config/plans"
import { getDropLimits } from "@/lib/billing/limits"
import { getOrgLimitContext } from "@/lib/data/auth"
import { getOrgAdminEmails } from "@/lib/data/organization"
import { sendSubscriptionCanceledEmail } from "@/lib/email/send"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/services/audit"
import { restoreGraceStampedDrops } from "@/lib/services/drop/grace"
import { recordRetentionNotice } from "@/lib/services/form/retention-notice"

import { formRetentionDeadline } from "./dunning"

const logger = createLogger("OrgBilling")

/**
 * An organization's Business subscription was lost — canceled, deleted, or
 * given up on after failed payments. Member entitlements revert
 * automatically (getEffectiveTiers no longer finds an active org subscription),
 * so here we mirror the PERSONAL downgrade side-effects at the ORG scope:
 *
 *  - set the date from which Form responses fall back to Free retention,
 *  - give the org's unlimited (Pro) Drops a grace-period expiry,
 *  - notify the org's owners/admins (not just the billing user), and
 *  - record an org audit-trail entry.
 *
 * Distinct from the personal flow in the Stripe webhook, which would otherwise
 * only touch the billing user's personal drops and inbox.
 */
export async function handleOrgSubscriptionLoss(
    organizationId: string,
    dropGraceExpiry: Date,
    opts: { notify?: boolean } = {},
): Promise<void> {
    // Callers dedupe repeated loss signals for the same subscription; only the
    // first one restarts the Form deadline, notifies admins and is audited.
    const firstSignal = opts.notify !== false

    // A deadline left over from an earlier failed payment has usually passed
    // already, and would let the next cleanup delete responses unannounced.
    const formRetentionDate = formRetentionDeadline()
    await prisma.organization.updateMany({
        where: { id: organizationId, ...(firstSignal ? {} : { formRetentionGraceUntil: null }) },
        data: { formRetentionGraceUntil: formRetentionDate },
    })

    // Pro feature lost: unlimited org drops get a grace-period expiry. The
    // marker lets restoreOrgDropGrace undo it if the subscription recovers.
    const stampedDrops = await prisma.drop.updateMany({
        where: {
            organizationId,
            expiresAt: null,
            deletedAt: null,
            // Form attachments are unlimited by design; their lifetime is
            // owned by Form submission retention, not the Drop plan.
            formSubmission: null,
            formStagingId: null,
            uploadTokens: { none: { formId: { not: null } } },
        },
        data: { expiresAt: dropGraceExpiry, billingGraceExpiresAt: dropGraceExpiry },
    })

    if (!firstSignal) return

    const emails = await getOrgAdminEmails(organizationId)
    if (emails.length > 0) {
        try {
            const sent = await Promise.all(
                emails.map((email) =>
                    sendSubscriptionCanceledEmail(email, {
                        stampedDrops: stampedDrops.count,
                        dropExpiry: dropGraceExpiry,
                        formRetentionDate,
                        href: "/dashboard/team",
                    }),
                ),
            )
            if (sent.some((result) => result.success)) {
                await recordRetentionNotice(
                    { userId: null, organizationId },
                    PLAN_ENTITLEMENTS.form.free.retentionDays,
                    formRetentionDate,
                )
            }
        } catch (error) {
            // Never throw from a webhook path — Stripe would retry and re-send.
            logger.error("Failed to notify org admins of subscription loss", error, { organizationId })
        }
    }

    void audit({
        action: "org.billing.canceled",
        actorId: "system",
        organizationId,
        metadata: { dropGraceExpiry: dropGraceExpiry.toISOString() },
    })
}

/**
 * The organization's subscription recovered: restore drops that the loss gave
 * a grace expiry, within what the org's current plan allows (see
 * restoreGraceStampedDrops). A drop whose expiry was changed since keeps it;
 * only the marker is cleared.
 */
export async function restoreOrgDropGrace(organizationId: string): Promise<number> {
    const orgCtx = await getOrgLimitContext(organizationId)
    const restored = await restoreGraceStampedDrops(
        Prisma.sql`"organizationId" = ${organizationId}`,
        getDropLimits(orgCtx).maxExpiry,
    )
    if (restored > 0) {
        logger.info("Restored org drops after subscription recovery", { organizationId, restored })
    }
    return restored
}
