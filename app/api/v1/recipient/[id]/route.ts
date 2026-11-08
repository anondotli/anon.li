/**
 * GET    /api/v1/recipient/:id — get a recipient
 * PATCH  /api/v1/recipient/:id — update a recipient (make it the default)
 * DELETE /api/v1/recipient/:id — delete a recipient
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { parseJsonBody } from "@/lib/api/request"
import { apiDeleted, apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { serializeRecipient, updateRecipientSchema } from "@/lib/api/v1/recipient"
import { RecipientService } from "@/lib/services/recipient"

export const dynamic = "force-dynamic"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const GET = withPolicy<RouteParams>(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        rateLimit: "api",
    },
    async (ctx, routeContext) => {
        const { id } = await routeContext.params
        const recipient = await RecipientService.getRecipient(scopeFromContext(ctx), id)
        return apiSuccess(serializeRecipient(recipient), ctx.requestId)
    },
)

export const PATCH = withPolicy<RouteParams>(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "recipientOps",
    },
    async (ctx, routeContext) => {
        const { id } = await routeContext.params
        const { is_default } = await parseJsonBody(ctx.request, updateRecipientSchema)
        const scope = scopeFromContext(ctx)

        if (is_default) await RecipientService.setAsDefault(scope, id)

        return apiSuccess(serializeRecipient(await RecipientService.getRecipient(scope, id)), ctx.requestId)
    },
)

export const DELETE = withPolicy<RouteParams>(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "recipientOps",
    },
    async (ctx, routeContext) => {
        const { id } = await routeContext.params
        await RecipientService.deleteRecipient(scopeFromContext(ctx), id)
        return apiDeleted(id, ctx.requestId)
    },
)
