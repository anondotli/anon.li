/**
 * GET    /api/v1/form/submission/:sid — a submission's ciphertext (owner, read-only)
 * PATCH  /api/v1/form/submission/:sid — mark it read
 * DELETE /api/v1/form/submission/:sid — delete it and its attachments
 */

import { parsePathParam } from "@/lib/api/request"
import { apiDeleted, apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { FormService } from "@/lib/services/form/service"
import { SubmissionId } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ sid: string }>
}

async function submissionIdFrom(routeContext: RouteParams): Promise<string> {
    return parsePathParam((await routeContext.params).sid, SubmissionId, "sid")
}

const ownerPolicy = {
    auth: "api_key_or_session",
    organizationAccess: "subscribed",
    apiQuota: "form",
    requireCsrf: true,
    rateLimit: "formOps",
} as const

export const GET = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "form",
        rateLimit: "formSubmissionRead",
    },
    async (ctx, routeContext) => {
        const submission = await FormService.getSubmission(await submissionIdFrom(routeContext), scopeFromContext(ctx))
        return apiSuccess(
            {
                id: submission.id,
                ephemeral_pub_key: submission.ephemeralPubKey,
                iv: submission.iv,
                encrypted_payload: submission.encryptedPayload,
                attached_drop_id: submission.attachedDropId,
                created_at: submission.createdAt.toISOString(),
                read_at: submission.readAt?.toISOString() ?? null,
            },
            ctx.requestId,
        )
    },
)

export const PATCH = withPolicy<RouteParams>(ownerPolicy, async (ctx, routeContext) => {
    const id = await submissionIdFrom(routeContext)
    const readAt = await FormService.markSubmissionRead(id, scopeFromContext(ctx))
    return apiSuccess({ id, read_at: readAt.toISOString() }, ctx.requestId)
})

export const DELETE = withPolicy<RouteParams>(ownerPolicy, async (ctx, routeContext) => {
    const id = await submissionIdFrom(routeContext)
    await FormService.deleteSubmission(id, scopeFromContext(ctx))
    return apiDeleted(id, ctx.requestId)
})
