/**
 * GET    /api/v1/domain/:id — get a domain and the DNS records it needs
 * DELETE /api/v1/domain/:id — delete a domain
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { apiDeleted, apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { serializeDomain } from "@/lib/api/v1/domain"
import { getDomainById } from "@/lib/data/domain"
import { NotFoundError } from "@/lib/errors"
import { DomainService } from "@/lib/services/domain"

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
        const domain = await getDomainById(id, scopeFromContext(ctx))
        if (!domain) throw new NotFoundError("Domain not found")
        return apiSuccess(serializeDomain(domain), ctx.requestId)
    },
)

export const DELETE = withPolicy<RouteParams>(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "domainOps",
    },
    async (ctx, routeContext) => {
        const { id } = await routeContext.params
        await DomainService.deleteDomain(scopeFromContext(ctx), id)
        return apiDeleted(id, ctx.requestId)
    },
)
