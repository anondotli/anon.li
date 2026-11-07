/**
 * GET /api/v1/form/[id]/submission — list submissions (creator only).
 */

import { apiError, apiList, ErrorCodes, zodErrorToDetails } from "@/lib/api/response"
import { withPolicy, scopeFromContext } from "@/lib/api/route-policy"
import { FormService } from "@/lib/services/form/service"
import { FormId, listSubmissionsQuerySchema } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const GET = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "form",
        rateLimit: "formSubmissionRead",
    },
    async (ctx, routeContext) => {
        const { id: rawId } = await routeContext.params
        const parsedId = FormId.safeParse(rawId)
        if (!parsedId.success) {
            return apiError("Invalid form ID", ErrorCodes.VALIDATION_ERROR, ctx.requestId, 400)
        }
        const id = parsedId.data
        const url = new URL(ctx.request.url)
        const parsed = listSubmissionsQuerySchema.safeParse({
            limit: url.searchParams.get("limit"),
            offset: url.searchParams.get("offset"),
            unreadOnly: url.searchParams.get("unreadOnly"),
            includePayload: url.searchParams.get("include") === "payload" ? "true" : undefined,
        })
        if (!parsed.success) {
            return apiError(
                "Invalid query",
                ErrorCodes.VALIDATION_ERROR,
                ctx.requestId,
                400,
                zodErrorToDetails(parsed.error),
            )
        }

        const result = await FormService.listSubmissions(id, scopeFromContext(ctx), parsed.data)
        const data = result.submissions.map((s) => ({
            id: s.id,
            created_at: s.createdAt.toISOString(),
            read_at: s.readAt?.toISOString() ?? null,
            has_attached_drop: s.hasAttachedDrop,
            attached_drop_id: s.attachedDropId,
            ...(s.payload
                ? {
                      ephemeral_pub_key: s.payload.ephemeralPubKey,
                      iv: s.payload.iv,
                      encrypted_payload: s.payload.encryptedPayload,
                  }
                : {}),
        }))

        return apiList(data, ctx.requestId, {
            total: result.total,
            limit: parsed.data.limit,
            offset: parsed.data.offset,
        })
    },
)
