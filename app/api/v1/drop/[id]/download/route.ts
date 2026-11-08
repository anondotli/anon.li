/**
 * POST /api/v1/drop/:id/download — spend one download and get a URL per file
 *
 * Downloading every file this way spends one download for the whole drop;
 * fetching files one by one (GET /drop/:id/file/:fileId) spends one each.
 *
 * Authentication: none (the decryption key never reaches the server).
 * Recipient-restricted drops need the recipient's token in X-Drop-Recipient.
 */

import { apiSuccess } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import { DropUnavailableError } from "@/lib/drop/availability"
import { getClientIp } from "@/lib/infra/rate-limit"
import { downloadWholeDrop } from "@/lib/services/drop/download"
import { recordAccessEvent } from "@/lib/services/drop/recipient"

interface RouteParams {
    params: Promise<{ id: string }>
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
        if (!download.ok) throw new DropUnavailableError(download.reason)

        // Owner-facing access log: one event for the whole-drop (ZIP) download.
        void recordAccessEvent({
            dropId,
            recipientId: download.recipientId,
            eventType: "zip_all",
            ip: await getClientIp(),
            userAgent: ctx.request.headers.get("user-agent"),
        })

        const response = apiSuccess({ download_urls: download.downloadUrls }, ctx.requestId)
        response.headers.set("Cache-Control", "no-store, max-age=0")
        response.headers.set("Referrer-Policy", "no-referrer")
        return response
    },
)
