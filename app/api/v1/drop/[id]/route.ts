/**
 * GET    /api/v1/drop/:id                  — public metadata for the download page
 * DELETE /api/v1/drop/:id                  — delete a drop (owner)
 * PATCH  /api/v1/drop/:id?action=complete  — mark an upload complete
 * PATCH  /api/v1/drop/:id?action=finish    — complete multipart uploads, then the drop
 * PATCH  /api/v1/drop/:id?action=toggle    — disable or re-enable the link
 */

import { enforceRateLimit } from "@/lib/api/rate-limit"
import { parseJsonBody } from "@/lib/api/request"
import { requestIdFrom } from "@/lib/api/request-id"
import { apiDeleted, apiErrorFromUnknown, apiSuccess, withApiHeaders } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { completeDropSchema, finishDropSchema, serializeDropMetadata, toggleDropSchema } from "@/lib/api/v1/drop"
import type { OwnerScope } from "@/lib/auth/ownership"
import { getPublicDropMetadata } from "@/lib/drop/metadata"
import { NotFoundError, UnauthorizedError, ValidationError } from "@/lib/errors"
import { getClientIp } from "@/lib/infra/rate-limit"
import { DropService } from "@/lib/services/drop/service"
import { resolveTokenUploadAccess, scopeForTokenUploadAccess } from "@/lib/services/form/upload"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const GET = withPolicy<RouteParams>(
    {
        auth: "none",
        rateLimit: "dropMetadata",
        rateLimitIdentifier: async () => getClientIp(),
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params
        const perDropLimited = await enforceRateLimit(ctx, "dropMetadataPerDrop", `${await getClientIp()}:${dropId}`)
        if (perDropLimited) return perDropLimited

        const drop = await getPublicDropMetadata(dropId)
        if (!drop) throw new NotFoundError("Drop not found")
        return apiSuccess(serializeDropMetadata(drop), ctx.requestId)
    },
)

export const DELETE = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        rateLimit: "dropOps",
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params

        // The public API manages standalone drops only (matching GET /api/v1/drop):
        // form attachment/staging drops belong to their form, and soft-deleted
        // drops are gone — both answer 404.
        await DropService.deleteDrop(dropId, scopeFromContext(ctx), { standaloneOnly: true })
        return apiDeleted(dropId, ctx.requestId)
    },
)

const complete = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        checkBan: "upload",
        rateLimit: "dropOps",
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params
        await parseJsonBody(ctx.request, completeDropSchema)
        await DropService.completeDrop(dropId, scopeFromContext(ctx))
        return apiSuccess({ id: dropId, upload_complete: true }, ctx.requestId)
    },
)

const finish = withPolicy<RouteParams>(
    {
        auth: "optional_api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        checkBan: "upload",
        rateLimit: "dropOps",
        rateLimitIdentifier: async (ctx) => ctx.userId ?? (await getClientIp()),
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params
        // An upload token (guest and form uploads) acts in its owner's scope;
        // otherwise the signed-in caller's scope applies.
        let scope: OwnerScope | null
        if (ctx.request.headers.get("x-upload-token")) {
            const access = await resolveTokenUploadAccess(ctx.request, dropId)
            if (!access) throw new UnauthorizedError("Invalid upload token")
            scope = scopeForTokenUploadAccess(access)
        } else {
            scope = scopeFromContext(ctx)
        }

        const { files } = await parseJsonBody(ctx.request, finishDropSchema)
        await DropService.finishDrop(dropId, files, scope)
        return apiSuccess({ id: dropId, upload_complete: true }, ctx.requestId)
    },
)

const toggle = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        rateLimit: "dropOps",
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params
        const body = await parseJsonBody(ctx.request, toggleDropSchema)
        const scope = scopeFromContext(ctx)
        const disabled =
            body?.disabled === undefined
                ? await DropService.toggleDrop(dropId, scope, { standaloneOnly: true })
                : await DropService.setDropDisabled(dropId, scope, body.disabled, { standaloneOnly: true })

        return apiSuccess({ id: dropId, disabled }, ctx.requestId)
    },
)

const ACTIONS = { complete, finish, toggle }

export async function PATCH(request: Request, routeContext: RouteParams) {
    const action = new URL(request.url).searchParams.get("action")
    if (action && Object.hasOwn(ACTIONS, action)) {
        return ACTIONS[action as keyof typeof ACTIONS](request, routeContext)
    }

    // Outside withPolicy, so build the error response here.
    const requestId = requestIdFrom(request)
    return withApiHeaders(
        apiErrorFromUnknown(ValidationError.field("action", "Use complete, finish or toggle"), requestId),
        requestId,
    )
}
