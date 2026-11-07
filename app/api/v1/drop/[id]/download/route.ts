/**
 * POST /api/v1/drop/[id]/download
 * Record a download and get signed URLs for all files
 */

import { NextResponse } from "next/server"

import { apiError, ErrorCodes } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import type { DropUnavailableReason } from "@/lib/drop/availability"
import { getClientIp } from "@/lib/infra/rate-limit"
import { downloadWholeDrop } from "@/lib/services/drop/download"
import { recordAccessEvent } from "@/lib/services/drop/recipient"

interface RouteParams {
    params: Promise<{ id: string }>
}

/** Every refusal is a 404; only these reasons are worded specifically. */
const REFUSAL_MESSAGES: Partial<Record<DropUnavailableReason, string>> = {
    missing: "Drop not found",
    expired: "This drop has expired.",
    limit_reached: "Download limit reached.",
}

export const POST = withPolicy<RouteParams>(
    {
        auth: "none",
        rateLimit: "dropDownload",
        rateLimitIdentifier: async () => getClientIp(),
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params

        // Per-recipient access gate (zero-knowledge: the token gates ciphertext only).
        const recipientToken =
            ctx.request.headers.get("x-drop-recipient") ?? new URL(ctx.request.url).searchParams.get("r")
        const download = await downloadWholeDrop(dropId, recipientToken)
        if (!download.ok) {
            const message = REFUSAL_MESSAGES[download.reason] ?? "This drop is not available."
            return apiError(message, ErrorCodes.NOT_FOUND, ctx.requestId, 404)
        }

        // Owner-facing access log: one event for the whole-drop (ZIP) download.
        void recordAccessEvent({
            dropId,
            recipientId: download.recipientId,
            eventType: "zip_all",
            ip: await getClientIp(),
            userAgent: ctx.request.headers.get("user-agent"),
        })

        return NextResponse.json(
            { success: true, downloadUrls: download.downloadUrls },
            {
                headers: {
                    "Cache-Control": "no-store, max-age=0",
                    "Referrer-Policy": "no-referrer",
                },
            },
        )
    },
)
