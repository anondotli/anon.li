/**
 * GET  /api/v1/form — list forms
 * POST /api/v1/form — create a form
 *
 * Authentication: API key or session.
 */

import { parseJsonBody, parseSearchParams } from "@/lib/api/request"
import { apiCreated, apiList } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { createFormSchema, listFormsQuerySchema, serializeFormListItem } from "@/lib/api/v1/form"
import { ValidationError } from "@/lib/errors"
import { getFormOwnerEntitlements } from "@/lib/services/form/entitlements"
import { FormService } from "@/lib/services/form/service"
import { assertVaultIdentity } from "@/lib/vault/identity"

export const GET = withPolicy(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "form",
        rateLimit: "formList",
    },
    async (ctx) => {
        const { limit, offset, include_deleted } = parseSearchParams(ctx.request, listFormsQuerySchema)
        const scope = scopeFromContext(ctx)
        const [result, { limits }, submissionsUsedCurrentMonth] = await Promise.all([
            FormService.listForms(scope, { limit, offset, includeDeleted: include_deleted }),
            getFormOwnerEntitlements(scope),
            FormService.countCurrentMonthSubmissions(scope),
        ])

        return apiList(
            result.forms.map(serializeFormListItem),
            ctx.requestId,
            { total: result.total, limit, offset },
            {
                plan: {
                    forms_limit: limits.forms,
                    submissions_per_month: limits.submissionsPerMonth,
                    submissions_used_current_month: submissionsUsedCurrentMonth,
                    retention_days: limits.retentionDays,
                },
            },
        )
    },
)

export const POST = withPolicy(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "form",
        requireCsrf: true,
        checkBan: "upload",
        rateLimit: "formCreate",
    },
    async (ctx) => {
        const { vaultId, ...input } = await parseJsonBody(ctx.request, createFormSchema)
        const scope = scopeFromContext(ctx)

        // A team form's key is wrapped to the team key (FormService verifies the
        // generation again under the organization row lock); a personal form's
        // to the caller's current vault.
        if (scope.organizationId) {
            if (!input.orgKeyGeneration) {
                throw ValidationError.field("org_key_generation", "Required for a team form")
            }
        } else {
            if (!vaultId) throw ValidationError.field("vault_id", "Required for a personal form")
            await assertVaultIdentity(scope.userId, vaultId, input.vaultGeneration)
        }

        const form = await FormService.createForm(scope, input)
        return apiCreated(
            {
                id: form.id,
                title: form.title,
                public_key: form.publicKey,
                created_at: form.createdAt.toISOString(),
            },
            ctx.requestId,
        )
    },
)
