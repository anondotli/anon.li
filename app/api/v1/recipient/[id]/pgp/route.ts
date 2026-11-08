/**
 * PUT    /api/v1/recipient/:id/pgp — set the recipient's PGP public key
 * DELETE /api/v1/recipient/:id/pgp — remove it
 *
 * Both answer with the updated recipient.
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { parseJsonBody } from "@/lib/api/request"
import { apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { serializeRecipient, setPgpKeySchema } from "@/lib/api/v1/recipient"
import { RecipientService } from "@/lib/services/recipient"

export const dynamic = "force-dynamic"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const PUT = withPolicy<RouteParams>(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "pgpOps",
    },
    async (ctx, routeContext) => {
        const { id } = await routeContext.params
        const { public_key, name } = await parseJsonBody(ctx.request, setPgpKeySchema)
        const scope = scopeFromContext(ctx)

        await RecipientService.setPgpKey(scope, id, public_key, name)
        return apiSuccess(serializeRecipient(await RecipientService.getRecipient(scope, id)), ctx.requestId)
    },
)

export const DELETE = withPolicy<RouteParams>(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "pgpOps",
    },
    async (ctx, routeContext) => {
        const { id } = await routeContext.params
        const scope = scopeFromContext(ctx)

        await RecipientService.removePgpKey(scope, id)
        return apiSuccess(serializeRecipient(await RecipientService.getRecipient(scope, id)), ctx.requestId)
    },
)
