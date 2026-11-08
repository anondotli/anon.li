/**
 * GET    /api/v1/form/:id                — public form (what /f/:id renders)
 * PATCH  /api/v1/form/:id[?action=update] — update a form
 * PATCH  /api/v1/form/:id?action=toggle  — disable or re-enable a form
 * DELETE /api/v1/form/:id                — delete a form
 */

import { enforceRateLimit } from "@/lib/api/rate-limit"
import { parseJsonBody, parsePathParam } from "@/lib/api/request"
import { requestIdFrom } from "@/lib/api/request-id"
import { apiDeleted, apiErrorFromUnknown, apiSuccess, withApiHeaders, withNoStore } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { serializePublicForm, toggleFormSchema, updateFormSchema } from "@/lib/api/v1/form"
import { ValidationError } from "@/lib/errors"
import { getClientIp } from "@/lib/infra/rate-limit"
import { FormService } from "@/lib/services/form/service"
import { FormId } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ id: string }>
}

async function formIdFrom(routeContext: RouteParams): Promise<string> {
    return parsePathParam((await routeContext.params).id, FormId, "id")
}

const ownerPolicy = {
    auth: "api_key_or_session",
    organizationAccess: "subscribed",
    apiQuota: "form",
    requireCsrf: true,
    rateLimit: "formOps",
} as const

export const GET = withPolicy<RouteParams>(
    {
        auth: "none",
        rateLimit: "formList",
        rateLimitIdentifier: async () => getClientIp(),
    },
    async (ctx, routeContext) => {
        const id = await formIdFrom(routeContext)
        const perForm = await enforceRateLimit(ctx, "formList", `${await getClientIp()}:${id}`)
        if (perForm) return perForm

        const form = await FormService.getPublicForm(id)
        return withNoStore(apiSuccess(serializePublicForm(form), ctx.requestId))
    },
)

export const DELETE = withPolicy<RouteParams>(ownerPolicy, async (ctx, routeContext) => {
    const id = await formIdFrom(routeContext)
    await FormService.deleteForm(id, scopeFromContext(ctx))
    return apiDeleted(id, ctx.requestId)
})

const update = withPolicy<RouteParams>(ownerPolicy, async (ctx, routeContext) => {
    const id = await formIdFrom(routeContext)
    const changes = await parseJsonBody(ctx.request, updateFormSchema)
    const updated = await FormService.updateForm(id, scopeFromContext(ctx), changes)
    return apiSuccess({ id: updated.id, updated_at: updated.updatedAt.toISOString() }, ctx.requestId)
})

const toggle = withPolicy<RouteParams>(ownerPolicy, async (ctx, routeContext) => {
    const id = await formIdFrom(routeContext)
    const body = await parseJsonBody(ctx.request, toggleFormSchema)
    const scope = scopeFromContext(ctx)
    const disabled =
        body?.disabled === undefined
            ? await FormService.toggleForm(id, scope)
            : await FormService.setFormDisabled(id, scope, body.disabled)
    return apiSuccess({ id, disabled }, ctx.requestId)
})

export async function PATCH(request: Request, routeContext: RouteParams) {
    const action = new URL(request.url).searchParams.get("action")
    if (!action || action === "update") return update(request, routeContext)
    if (action === "toggle") return toggle(request, routeContext)

    // Outside withPolicy, so build the error response here.
    const requestId = requestIdFrom(request)
    return withApiHeaders(
        apiErrorFromUnknown(ValidationError.field("action", "Use update or toggle"), requestId),
        requestId,
    )
}
