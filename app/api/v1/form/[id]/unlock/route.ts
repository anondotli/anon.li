/**
 * POST /api/v1/form/[id]/unlock
 * Verifies a password-derived witness and returns the protected question
 * schema. The raw password never leaves the submitter's browser.
 */

import { z } from "zod"

import { apiError, apiSuccess, ErrorCodes, withNoStore, zodErrorToDetails } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import { ForbiddenError, NotFoundError } from "@/lib/errors"
import { getClientIp } from "@/lib/infra/rate-limit"
import { FormService } from "@/lib/services/form/service"
import { customKeyProofSchema, FormId } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ id: string }>
}

const bodySchema = z.object({ customKeyProof: customKeyProofSchema }).strict()

export const POST = withPolicy<RouteParams>(
    {
        auth: "none",
        rateLimit: "formUnlock",
        rateLimitIdentifier: async () => getClientIp(),
    },
    async (ctx, routeContext) => {
        const { id: rawId } = await routeContext.params
        const parsedId = FormId.safeParse(rawId)
        if (!parsedId.success) {
            return apiError("Invalid form ID", ErrorCodes.VALIDATION_ERROR, ctx.requestId, 400)
        }
        const id = parsedId.data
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

        try {
            const form = await FormService.getPublicForm(id, parsed.data)
            if (!form.customKey || !form.schema) {
                return apiError("Form is not password-protected", ErrorCodes.INVALID_REQUEST, ctx.requestId, 400)
            }
            return withNoStore(apiSuccess({ schema: form.schema }, ctx.requestId))
        } catch (error) {
            if (error instanceof NotFoundError) {
                return apiError(error.message, ErrorCodes.NOT_FOUND, ctx.requestId, 404)
            }
            if (error instanceof ForbiddenError) {
                return apiError("Invalid form password", ErrorCodes.FORBIDDEN, ctx.requestId, 403)
            }
            const status = (error as { status?: number }).status
            if (status === 410) {
                return apiError("Form has been taken down", ErrorCodes.GONE, ctx.requestId, 410)
            }
            throw error
        }
    },
)
