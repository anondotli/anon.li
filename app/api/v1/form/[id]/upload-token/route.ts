/**
 * POST /api/v1/form/[id]/upload-token
 * Issues a Drop + upload token scoped to a form submission.
 *
 * DELETE /api/v1/form/[id]/upload-token (X-Upload-Token header)
 * Revokes an abandoned upload so it stops counting against the form's live
 * staging cap, and deletes its staging drop.
 *
 * The staging drop inherits the form's tenant. Anonymous submitters are
 * allowed, but the token can only mutate this one form-bound drop.
 */

import { z } from "zod"

import { apiError, apiSuccess, ErrorCodes, withNoStore, zodErrorToDetails } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import { requireTurnstile } from "@/lib/auth/turnstile"
import { MAX_FORM_SUBMISSION_FILES } from "@/lib/form/schema"
import { getClientIp, rateLimit } from "@/lib/infra/rate-limit"
import { assertFormOpenForUploads, stageFormUpload } from "@/lib/services/form/staging"
import { revokeFormStagingUpload } from "@/lib/services/form/upload"
import { aesGcmIvSchema } from "@/lib/validations/encoding"
import { FormId } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ id: string }>
}

const bodySchema = z
    .object({
        iv: aesGcmIvSchema,
        files: z
            .array(
                z
                    .object({
                        fieldId: z.string().min(1).max(64),
                        size: z.number().int().positive(),
                        mimeType: z.string().min(1).max(200),
                    })
                    .strict(),
            )
            .min(1)
            .max(MAX_FORM_SUBMISSION_FILES),
        fileCount: z.number().int().min(1).max(MAX_FORM_SUBMISSION_FILES).optional(),
        expiry: z.number().int().min(1).max(30).optional(),
        turnstileToken: z.string().min(1).max(2048).optional(),
        customKeyProof: z
            .string()
            .regex(/^[A-Za-z0-9_-]+$/)
            .min(1)
            .max(512)
            .optional(),
    })
    .strict()

export const POST = withPolicy<RouteParams>(
    {
        auth: "optional_api_key_or_session",
        rateLimit: "formSubmitAuth",
        rateLimitIdentifier: async (ctx) => ctx.userId ?? (await getClientIp()),
    },
    async (ctx, routeContext) => {
        const { id: rawId } = await routeContext.params
        const parsedId = FormId.safeParse(rawId)
        if (!parsedId.success) {
            return apiError("Invalid form ID", ErrorCodes.VALIDATION_ERROR, ctx.requestId, 400)
        }
        const id = parsedId.data
        const clientIp = await getClientIp()
        const perIpLimited = await rateLimit("formSubmit", clientIp)
        if (perIpLimited) return perIpLimited
        const targetLimited = await rateLimit("formUploadTarget", id)
        if (targetLimited) return targetLimited
        const body = await ctx.request.json().catch(() => null)
        const parsed = bodySchema.safeParse(body)
        if (!parsed.success) {
            return apiError(
                "Validation failed",
                ErrorCodes.VALIDATION_ERROR,
                ctx.requestId,
                400,
                zodErrorToDetails(parsed.error),
            )
        }

        await assertFormOpenForUploads(id)
        await requireTurnstile(parsed.data.turnstileToken)

        const staged = await stageFormUpload(id, parsed.data)
        return withNoStore(
            apiSuccess(
                {
                    drop_id: staged.dropId,
                    upload_token: staged.uploadToken,
                    expires_at: staged.expiresAt?.toISOString() ?? null,
                },
                ctx.requestId,
            ),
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
        const { id: rawId } = await routeContext.params
        const parsedId = FormId.safeParse(rawId)
        if (!parsedId.success) {
            return apiError("Invalid form ID", ErrorCodes.VALIDATION_ERROR, ctx.requestId, 400)
        }
        const rawToken = ctx.request.headers.get("x-upload-token")
        if (!rawToken) {
            return apiError("Upload token required", ErrorCodes.VALIDATION_ERROR, ctx.requestId, 400)
        }

        const revoked = await revokeFormStagingUpload(parsedId.data, rawToken)
        if (!revoked) {
            return apiError("Upload not found", ErrorCodes.NOT_FOUND, ctx.requestId, 404)
        }
        return withNoStore(apiSuccess({ revoked: true }, ctx.requestId))
    },
)
