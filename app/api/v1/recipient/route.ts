/**
 * GET  /api/v1/recipient — list forwarding recipients
 * POST /api/v1/recipient — add a recipient (sends a verification email)
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { parseJsonBody } from "@/lib/api/request"
import { apiCreated, apiFullList } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { createRecipientSchema, serializeRecipient } from "@/lib/api/v1/recipient"
import { RecipientService } from "@/lib/services/recipient"

export const dynamic = "force-dynamic"

export const GET = withPolicy(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        rateLimit: "api",
    },
    async (ctx) => {
        const recipients = await RecipientService.getRecipients(scopeFromContext(ctx))
        return apiFullList(recipients.map(serializeRecipient), ctx.requestId)
    },
)

export const POST = withPolicy(
    {
        auth: "api_key",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "recipientOps",
    },
    async (ctx) => {
        const { email } = await parseJsonBody(ctx.request, createRecipientSchema)
        const recipient = await RecipientService.addRecipient(scopeFromContext(ctx), email)
        // A new recipient forwards no aliases yet.
        return apiCreated(serializeRecipient({ ...recipient, _count: { aliases: 0 } }), ctx.requestId)
    },
)
