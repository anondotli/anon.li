/**
 * GET  /api/v1/domain — list custom domains
 * POST /api/v1/domain — add a custom domain
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { parseJsonBody } from "@/lib/api/request"
import { apiCreated, apiFullList } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { createDomainSchema, serializeDomain } from "@/lib/api/v1/domain"
import { getDomainsNewestFirst } from "@/lib/data/domain"
import { DomainService } from "@/lib/services/domain"

export const dynamic = "force-dynamic"

export const GET = withPolicy(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        rateLimit: "api",
    },
    async (ctx) => {
        const domains = await getDomainsNewestFirst(scopeFromContext(ctx))
        return apiFullList(domains.map(serializeDomain), ctx.requestId)
    },
)

export const POST = withPolicy(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "domainCreate",
    },
    async (ctx) => {
        const { domain: name } = await parseJsonBody(ctx.request, createDomainSchema)
        const domain = await DomainService.createDomain(scopeFromContext(ctx), name)
        return apiCreated(serializeDomain(domain), ctx.requestId)
    },
)
