/**
 * POST /api/v1/form/:id/submit — submit a response
 *
 * The body is hybrid-encrypted to the form's public key in the browser;
 * anon.li stores the ciphertext and never sees the answers.
 *
 * Authentication: none required. A signed-in respondent still passes the
 * bot check: their login says nothing about the form owner's target.
 */

import { after } from "next/server"

import { enforceRateLimit } from "@/lib/api/rate-limit"
import { parseJsonBody, parsePathParam } from "@/lib/api/request"
import { apiCreated } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import { submitFormSchema } from "@/lib/api/v1/form"
import { requireTurnstile } from "@/lib/auth/turnstile"
import { getClientIp } from "@/lib/infra/rate-limit"
import { notifyFormSubmission } from "@/lib/services/form/notifications"
import { FormService } from "@/lib/services/form/service"
import { FormId } from "@/lib/validations/form"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const POST = withPolicy<RouteParams>(
    {
        auth: "optional_api_key_or_session",
        rateLimit: "formSubmitAuth",
        rateLimitIdentifier: async (ctx) => ctx.userId ?? (await getClientIp()),
    },
    async (ctx, routeContext) => {
        const id = parsePathParam((await routeContext.params).id, FormId, "id")
        const ip = await getClientIp()
        const limited = await enforceRateLimit(ctx, "formSubmit", ip)
        if (limited) return limited

        const { turnstileToken, ...submission } = await parseJsonBody(ctx.request, submitFormSchema)

        // Attachment submissions reuse the one-time upload token issued after
        // an earlier Turnstile check.
        if (!submission.attachedDropId) await requireTurnstile(turnstileToken)

        const recorded = await FormService.recordSubmission(id, submission, {
            submitterUserId: ctx.userId ?? null,
            submitterIp: ip,
        })
        // Keep the serverless invocation alive for delivery while preserving
        // the successful submission response if email itself fails.
        after(() => notifyFormSubmission(id, recorded.id))

        return apiCreated({ id: recorded.id, created_at: recorded.createdAt.toISOString() }, ctx.requestId)
    },
)
