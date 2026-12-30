/**
 * GET  /api/v1/drop/:id/recipients — list a drop's named recipients (owner)
 * POST /api/v1/drop/:id/recipients — add recipients and/or set "restrict
 *      downloads to named recipients"
 *
 * POST returns each new recipient's access token once, so the caller can build
 * the share link with the decryption key in the fragment; the server never
 * sees the key. With `notify`, `notified` tells whether the share email was
 * sent. Listing never returns tokens.
 */

import { enforceRateLimit } from "@/lib/api/rate-limit"
import { parseJsonBody } from "@/lib/api/request"
import { apiCreated, apiFullList, apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { addDropRecipientsSchema, serializeCreatedRecipient, serializeDropRecipient } from "@/lib/api/v1/drop"
import { DropService } from "@/lib/services/drop/service"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const GET = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        rateLimit: "dropOps",
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params
        const recipients = await DropService.listRecipients(scopeFromContext(ctx), dropId)
        return apiFullList(recipients.map(serializeDropRecipient), ctx.requestId)
    },
)

export const POST = withPolicy<RouteParams>(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        rateLimit: "dropOps",
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params
        const { recipients, restrict, notify } = await parseJsonBody(ctx.request, addDropRecipientsSchema)
        const scope = scopeFromContext(ctx)

        if (notify && recipients.length > 0) {
            const limited = await enforceRateLimit(ctx, "dropShareEmail", scope.userId)
            if (limited) return limited
        }

        const created = await DropService.addRecipients(
            scope,
            dropId,
            recipients.map((recipient) => ({
                email: recipient.email,
                label: recipient.label ?? null,
                maxDownloads: recipient.maxDownloads ?? null,
                expiresAt: recipient.expiresAt ? new Date(recipient.expiresAt) : null,
            })),
            { restrict, notify },
        )

        // 201 when the request added recipients; 200 when it only changed the restriction.
        const respond = created.length > 0 ? apiCreated : apiSuccess
        return respond(created.map(serializeCreatedRecipient), ctx.requestId)
    },
)
