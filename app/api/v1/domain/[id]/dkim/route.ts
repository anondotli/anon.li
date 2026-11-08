/**
 * POST /api/v1/domain/:id/dkim — generate a new DKIM key pair
 *
 * Answers with the updated domain; publish `dns_records.dkim`, then verify.
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { serializeDomain } from "@/lib/api/v1/domain"
import { getDomainById } from "@/lib/data/domain"
import { NotFoundError } from "@/lib/errors"
import { DomainService } from "@/lib/services/domain"

export const dynamic = "force-dynamic"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const POST = withPolicy<RouteParams>(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "domainOps",
    },
    async (ctx, routeContext) => {
        const { id } = await routeContext.params
        const scope = scopeFromContext(ctx)
        await DomainService.regenerateDkim(scope, id)

        const domain = await getDomainById(id, scope)
        if (!domain) throw new NotFoundError("Domain not found")
        return apiSuccess(serializeDomain(domain), ctx.requestId)
    },
)
