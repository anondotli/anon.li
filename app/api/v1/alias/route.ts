/**
 * GET  /api/v1/alias                — list aliases
 * POST /api/v1/alias                — create an alias
 * POST /api/v1/alias?generate=true  — create a random alias (body optional)
 *
 * Bitwarden's generator posts to /api/v1/aliases instead.
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { paginationQuerySchema, parseJsonBody, parseSearchParams } from "@/lib/api/request"
import { apiCreated, apiList } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { createAliasSchema, generateAliasSchema, serializeAlias } from "@/lib/api/v1/alias"
import { AliasService } from "@/lib/services/alias"

export const dynamic = "force-dynamic"

export const GET = withPolicy(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        apiQuota: "alias",
        rateLimit: "api",
    },
    async (ctx) => {
        const { limit, offset } = parseSearchParams(ctx.request, paginationQuerySchema)
        const scope = scopeFromContext(ctx)
        const [aliases, total] = await Promise.all([
            AliasService.getAliases(scope, { limit, offset }),
            AliasService.countAliases(scope),
        ])

        return apiList(aliases.map(serializeAlias), ctx.requestId, { total, limit, offset })
    },
)

export const POST = withPolicy(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        apiQuota: "alias",
        requireCsrf: true,
        checkBan: "alias",
        rateLimit: "aliasCreate",
    },
    async (ctx) => {
        const generate = new URL(ctx.request.url).searchParams.get("generate") === "true"
        const input = await parseJsonBody(ctx.request, generate ? generateAliasSchema : createAliasSchema)
        const alias = await AliasService.createAlias(scopeFromContext(ctx), input)

        return apiCreated(serializeAlias(alias), ctx.requestId)
    },
)
