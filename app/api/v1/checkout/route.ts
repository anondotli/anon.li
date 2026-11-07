/**
 * POST /api/v1/checkout - Create a Stripe checkout session
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { z } from "zod"

import { apiError, apiSuccess, ErrorCodes, withNoStore, zodErrorToDetails } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { isOrgScope } from "@/lib/auth/ownership"
import { createPersonalCheckoutSession } from "@/lib/services/billing/checkout"

export const dynamic = "force-dynamic"

const checkoutSchema = z.object({
    product: z.enum(["bundle", "alias", "drop"]),
    tier: z.enum(["plus", "pro"]),
    frequency: z.enum(["monthly", "yearly"]),
    promoCode: z.string().max(50).optional(),
})

export const POST = withPolicy(
    {
        auth: "api_key",
        requireCsrf: true,
        rateLimit: "stripeOps",
    },
    async (ctx) => {
        if (!ctx.userId) {
            return apiError("Unauthorized - API key required", ErrorCodes.UNAUTHORIZED, ctx.requestId, 401)
        }
        if (isOrgScope(scopeFromContext(ctx))) {
            return apiError("A personal API key is required", ErrorCodes.FORBIDDEN, ctx.requestId, 403)
        }

        const body = await ctx.request.json().catch(() => null)
        const validation = checkoutSchema.safeParse(body)
        if (!validation.success) {
            return apiError(
                "Validation failed",
                ErrorCodes.VALIDATION_ERROR,
                ctx.requestId,
                400,
                zodErrorToDetails(validation.error),
            )
        }

        const url = await createPersonalCheckoutSession({ userId: ctx.userId, ...validation.data, flow: "api" })
        return withNoStore(apiSuccess({ url }, ctx.requestId))
    },
)
