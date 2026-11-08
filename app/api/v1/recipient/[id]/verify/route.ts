/**
 * POST /api/v1/recipient/:id/verify — resend the verification email
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { RecipientService } from "@/lib/services/recipient"

export const dynamic = "force-dynamic"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const POST = withPolicy<RouteParams>(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "emailResend",
    },
    async (ctx, routeContext) => {
        const { id } = await routeContext.params
        await RecipientService.resendVerification(scopeFromContext(ctx), id)
        return apiSuccess({ id, verification_sent: true }, ctx.requestId)
    },
)
