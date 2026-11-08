/**
 * POST /api/v1/form/:id/unlock — get a password-protected form's questions
 *
 * The browser derives a proof from the form password; the password itself
 * never leaves the respondent's device.
 */

import { parseJsonBody, parsePathParam } from "@/lib/api/request"
import { apiSuccess, withNoStore } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import { unlockFormSchema } from "@/lib/api/v1/form"
import { ApiError, ForbiddenError } from "@/lib/errors"
import { getClientIp } from "@/lib/infra/rate-limit"
import { FormService } from "@/lib/services/form/service"
import { FormId } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const POST = withPolicy<RouteParams>(
    {
        auth: "none",
        rateLimit: "formUnlock",
        rateLimitIdentifier: async () => getClientIp(),
    },
    async (ctx, routeContext) => {
        const id = parsePathParam((await routeContext.params).id, FormId, "id")
        const { custom_key_proof } = await parseJsonBody(ctx.request, unlockFormSchema)

        const form = await FormService.getPublicForm(id, { customKeyProof: custom_key_proof }).catch((error) => {
            // A wrong proof is the respondent's typo, not an access-control event.
            throw error instanceof ForbiddenError ? new ForbiddenError("Invalid form password") : error
        })
        if (!form.customKey || !form.schema) {
            throw new ApiError("This form isn't password-protected", 400, "INVALID_REQUEST")
        }
        return withNoStore(apiSuccess({ schema: form.schema }, ctx.requestId))
    },
)
