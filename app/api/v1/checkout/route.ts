/**
 * POST /api/v1/checkout - Create a Stripe checkout session
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { z } from "zod"

import { parseJsonBody } from "@/lib/api/request"
import { apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { isOrgScope } from "@/lib/auth/ownership"
import { ForbiddenError } from "@/lib/errors"
import { createPersonalCheckoutSession } from "@/lib/services/billing/checkout"

export const dynamic = "force-dynamic"

const checkoutSchema = z
    .object({
        product: z.enum(["bundle", "alias", "drop", "form"]),
        tier: z.enum(["plus", "pro"]),
        frequency: z.enum(["monthly", "yearly"]),
        promo_code: z.string().max(50).optional(),
    })
    .strict()

export const POST = withPolicy(
    {
        auth: "api_key",
        requireCsrf: true,
        rateLimit: "stripeOps",
    },
    async (ctx) => {
        const scope = scopeFromContext(ctx)
        if (isOrgScope(scope)) throw new ForbiddenError("A personal API key is required")

        const { promo_code, ...plan } = await parseJsonBody(ctx.request, checkoutSchema)
        const url = await createPersonalCheckoutSession({
            userId: scope.userId,
            ...plan,
            promoCode: promo_code,
            flow: "api",
        })
        return apiSuccess({ url }, ctx.requestId)
    },
)
