import "server-only"

import { PLAN_ENTITLEMENTS, type FormEntitlements } from "@/config/plans"
import { getEffectiveTiers } from "@/lib/billing/entitlements"
import { getEffectiveTier } from "@/lib/billing/limits"
import { DAY_MS } from "@/lib/constants"
import { getOrgLimitContext } from "@/lib/data/auth"

/**
 * Resolve a form's entitlements (tier + limits) from the RIGHT owner scope.
 *
 * An org-owned form (organizationId set) must derive its tier/limits from the
 * ORGANIZATION's plan — NOT from the creating user. Resolving from the creator
 * silently degraded org forms to free caps (and, worse, 0-day submission
 * retention) the moment the creator left the org or deleted their account
 * (userId → NULL). Personal forms continue to resolve from the user. Mirrors the
 * org-limit pattern Drop/Alias/Recipient already use via getOrgLimitContext.
 */

type FormTier = "free" | "plus" | "pro"
type DropTier = "free" | "plus" | "pro"

export interface FormOwnerRef {
    userId: string | null
    organizationId: string | null
}

/**
 * Resolved form owner entitlements. `tiers.form` drives form caps; `tiers.drop`
 * drives the attached-submission drop storage limit (getFormUploadQuotaOverride).
 * For an org-owned form both derive from the org's (Business → Pro) plan.
 *
 * `subscribed` is the purchase-first Teams gate: false only for an org with no
 * active Business subscription (a zero-capacity workspace). Personal owners are
 * always `subscribed` (free personal accounts keep their own caps). Callers that
 * create resources (FormService.createForm) reject when !subscribed; read paths
 * ignore it.
 */
export async function getFormOwnerEntitlements(
    owner: FormOwnerRef,
): Promise<{ limits: FormEntitlements; tiers: { form: FormTier; drop: DropTier }; subscribed: boolean }> {
    if (owner.organizationId) {
        const orgCtx = await getOrgLimitContext(owner.organizationId)
        const formSubscriptions = orgCtx.subscriptions.filter(
            (subscription) =>
                subscription.product === "form" ||
                subscription.product === "bundle" ||
                subscription.product === "business",
        )
        // Org plans (Business) grant a single tier across all products.
        const tier = getEffectiveTier({ ...orgCtx, subscriptions: formSubscriptions }) as FormTier
        const now = Date.now()
        const subscribed = formSubscriptions.some(
            (subscription) => !subscription.currentPeriodEnd || subscription.currentPeriodEnd.getTime() + DAY_MS > now,
        )
        return {
            limits: PLAN_ENTITLEMENTS.form[tier],
            tiers: { form: tier, drop: tier },
            subscribed,
        }
    }
    const tiers = await getEffectiveTiers(owner.userId)
    return {
        limits: PLAN_ENTITLEMENTS.form[tiers.form],
        tiers: { form: tiers.form, drop: tiers.drop },
        subscribed: true,
    }
}
