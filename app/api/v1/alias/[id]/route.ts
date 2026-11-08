/**
 * GET    /api/v1/alias/:id — get an alias (by id or email address)
 * PATCH  /api/v1/alias/:id — update an alias
 * DELETE /api/v1/alias/:id — delete an alias
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { parseJsonBody } from "@/lib/api/request"
import { apiDeleted, apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy, type PolicyContext } from "@/lib/api/route-policy"
import { serializeAlias, updateAliasSchema } from "@/lib/api/v1/alias"
import { getAliasById, resolveAlias } from "@/lib/data/alias"
import { NotFoundError } from "@/lib/errors"
import { AliasService } from "@/lib/services/alias"

export const dynamic = "force-dynamic"

interface RouteParams {
    params: Promise<{ id: string }>
}

const policy = {
    auth: "api_key",
    organizationAccess: "subscribed",
    apiQuota: "alias",
    rateLimit: "api",
} as const

async function findAlias(ctx: PolicyContext, routeContext: RouteParams) {
    const { id } = await routeContext.params
    const scope = scopeFromContext(ctx)
    const alias = await resolveAlias(id, scope)
    if (!alias) throw new NotFoundError("Alias not found")
    return { alias, scope }
}

export const GET = withPolicy<RouteParams>(policy, async (ctx, routeContext) => {
    const { alias } = await findAlias(ctx, routeContext)
    return apiSuccess(serializeAlias(alias), ctx.requestId)
})

export const PATCH = withPolicy<RouteParams>({ ...policy, requireCsrf: true }, async (ctx, routeContext) => {
    const changes = await parseJsonBody(ctx.request, updateAliasSchema)
    const { alias, scope } = await findAlias(ctx, routeContext)

    if (Object.keys(changes).length > 0) {
        await AliasService.updateAlias(scope, alias.id, changes)
    }

    const updated = await getAliasById(alias.id, scope)
    if (!updated) throw new NotFoundError("Alias not found")
    return apiSuccess(serializeAlias(updated), ctx.requestId)
})

export const DELETE = withPolicy<RouteParams>({ ...policy, requireCsrf: true }, async (ctx, routeContext) => {
    const { alias, scope } = await findAlias(ctx, routeContext)
    await AliasService.deleteAlias(scope, alias.id)
    return apiDeleted(alias.id, ctx.requestId)
})
