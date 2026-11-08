/**
 * DELETE /api/v1/drop/:id/recipients/:recipientId — revoke a recipient (owner)
 *
 * Revocation stops future downloads with that recipient's token; it can't
 * take back files already downloaded. Idempotent. The recipient stays in the
 * list with `revoked_at` set, so the answer is { id, revoked: true }.
 */

import { apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { DropService } from "@/lib/services/drop/service"

interface RouteParams {
    params: Promise<{ id: string; recipientId: string }>
}

export const DELETE = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        rateLimit: "dropOps",
    },
    async (ctx, routeContext) => {
        const { id: dropId, recipientId } = await routeContext.params
        await DropService.revokeRecipient(scopeFromContext(ctx), dropId, recipientId)
        return apiSuccess({ id: recipientId, revoked: true }, ctx.requestId)
    },
)
