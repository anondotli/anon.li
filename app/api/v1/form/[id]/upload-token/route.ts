/**
 * POST   /api/v1/form/:id/upload-token — open an attachment upload for a submission
 * DELETE /api/v1/form/:id/upload-token — abandon it (X-Upload-Token header)
 *
 * POST creates a staging drop under the form's owner and a one-time upload
 * token that can only write to that drop. DELETE frees the form's staging
 * slot and deletes the drop. Respondents need no account.
 */

import { enforceRateLimit } from "@/lib/api/rate-limit"
import { parseJsonBody, parsePathParam } from "@/lib/api/request"
import { apiCreated, apiDeleted, withNoStore } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import { uploadTokenSchema } from "@/lib/api/v1/form"
import { requireTurnstile } from "@/lib/auth/turnstile"
import { NotFoundError, UnauthorizedError } from "@/lib/errors"
import { getClientIp } from "@/lib/infra/rate-limit"
import { assertFormOpenForUploads, stageFormUpload } from "@/lib/services/form/staging"
import { revokeFormStagingUpload } from "@/lib/services/form/upload"
import { FormId } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const POST = withPolicy<RouteParams>(
    {
        auth: "optional_api_key_or_session",
        rateLimit: "formSubmitAuth",
        rateLimitIdentifier: async (ctx) => ctx.userId ?? (await getClientIp()),
    },
    async (ctx, routeContext) => {
        const id = parsePathParam((await routeContext.params).id, FormId, "id")
        const perIp = await enforceRateLimit(ctx, "formSubmit", await getClientIp())
        if (perIp) return perIp

        const { turnstileToken, ...request } = await parseJsonBody(ctx.request, uploadTokenSchema)
        await assertFormOpenForUploads(id)
        await requireTurnstile(turnstileToken)
        // Counted only after the challenge, so bots can't use up the budget
        // every respondent of this form shares.
        const perForm = await enforceRateLimit(ctx, "formUploadTarget", id)
        if (perForm) return perForm

        const staged = await stageFormUpload(id, request)
        return apiCreated(
            {
                drop_id: staged.dropId,
                upload_token: staged.uploadToken,
                expires_at: staged.expiresAt?.toISOString() ?? null,
            },
            ctx.requestId,
        )
    },
)

export const DELETE = withPolicy<RouteParams>(
    {
        // The upload token itself is the capability; no session is involved.
        auth: "none",
        rateLimit: "dropAbortUpload",
        rateLimitIdentifier: async () => getClientIp(),
    },
    async (ctx, routeContext) => {
        const id = parsePathParam((await routeContext.params).id, FormId, "id")
        const rawToken = ctx.request.headers.get("x-upload-token")
        if (!rawToken) throw new UnauthorizedError("Upload token required")

        const dropId = await revokeFormStagingUpload(id, rawToken)
        if (!dropId) throw new NotFoundError("Upload not found")
        return withNoStore(apiDeleted(dropId, ctx.requestId))
    },
)
