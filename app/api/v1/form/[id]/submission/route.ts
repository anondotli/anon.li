/**
 * GET /api/v1/form/:id/submission — list a form's submissions (owner)
 *
 * `?include=payload` adds each submission's ciphertext so a page decrypts in
 * one request. Listing never marks submissions read.
 */

import { parsePathParam, parseSearchParams } from "@/lib/api/request"
import { apiList } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { listSubmissionsQuerySchema, serializeSubmissionListItem } from "@/lib/api/v1/form"
import { FormService } from "@/lib/services/form/service"
import { FormId } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const GET = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "form",
        rateLimit: "formSubmissionRead",
    },
    async (ctx, routeContext) => {
        const id = parsePathParam((await routeContext.params).id, FormId, "id")
        const { limit, offset, unread_only, include } = parseSearchParams(ctx.request, listSubmissionsQuerySchema)

        const result = await FormService.listSubmissions(id, scopeFromContext(ctx), {
            limit,
            offset,
            unreadOnly: unread_only,
            includePayload: include === "payload",
        })
        return apiList(result.submissions.map(serializeSubmissionListItem), ctx.requestId, {
            total: result.total,
            limit,
            offset,
        })
    },
)
