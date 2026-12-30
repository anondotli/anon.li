/**
 * GET    /api/v1/drop/:id/file/:fileId — authorize one file download
 * DELETE /api/v1/drop/:id/file/:fileId — abort an unfinished upload
 *
 * GET answers { url } (a presigned storage URL) to clients that send
 * `Accept: application/json` or X-Drop-Recipient, and redirects plain
 * link clients to that URL. The ciphertext never passes through anon.li.
 */

import { NextResponse } from "next/server"

import { parseJsonBody } from "@/lib/api/request"
import { apiDeleted, apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { abortDropFileSchema } from "@/lib/api/v1/drop"
import type { OwnerScope } from "@/lib/auth/ownership"
import { DropUnavailableError } from "@/lib/drop/availability"
import { UnauthorizedError } from "@/lib/errors"
import { getClientIp } from "@/lib/infra/rate-limit"
import { downloadDropFile } from "@/lib/services/drop/download"
import { recordAccessEvent } from "@/lib/services/drop/recipient"
import { abortFileUpload } from "@/lib/services/drop/upload"
import { resolveTokenUploadAccess, scopeForTokenUploadAccess } from "@/lib/services/form/upload"

interface RouteParams {
    params: Promise<{ id: string; fileId: string }>
}

export const dynamic = "force-dynamic"

const DOWNLOAD_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate",
    // Never leak a `?r=` recipient token to storage via Referer.
    "Referrer-Policy": "no-referrer",
}

export const GET = withPolicy<RouteParams>(
    {
        auth: "none",
        rateLimit: "download",
        rateLimitIdentifier: async () => getClientIp(),
    },
    async (ctx, routeContext) => {
        const { id: dropId, fileId } = await routeContext.params
        const { request } = ctx

        // Per-recipient access token: header (set by the web client) or `?r=` fallback.
        const recipientToken = request.headers.get("x-drop-recipient") ?? new URL(request.url).searchParams.get("r")
        const range = request.headers.get("Range")
        const download = await downloadDropFile(dropId, fileId, recipientToken, {
            isResumeRange: Boolean(range) && range !== "bytes=0-",
        })
        if (!download.ok) throw new DropUnavailableError(download.reason)

        // Counting model (intentional): this route spends one download per file
        // fetched; POST /api/v1/drop/:id/download ("download all") spends one
        // for the whole drop. A resumed Range request may go uncounted, but the
        // URL still covers the whole object, so the owner's log always shows it.
        void recordAccessEvent({
            dropId,
            recipientId: download.recipientId,
            fileId,
            eventType: "download",
            ip: await getClientIp(),
            userAgent: request.headers.get("user-agent"),
        })

        // The browser client asks for JSON so it can make a fresh, credential-
        // free request to storage: a cross-origin redirect could otherwise
        // forward X-Drop-Recipient to the storage endpoint.
        const wantsJson =
            request.headers.get("accept")?.includes("application/json") || request.headers.has("x-drop-recipient")
        if (!wantsJson) return NextResponse.redirect(download.url, { status: 302, headers: DOWNLOAD_HEADERS })

        const response = apiSuccess({ url: download.url }, ctx.requestId)
        for (const [name, value] of Object.entries(DOWNLOAD_HEADERS)) {
            response.headers.set(name, value)
        }
        return response
    },
)

export const DELETE = withPolicy<RouteParams>(
    {
        auth: "optional_api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        rateLimit: "dropAbortUpload",
        rateLimitIdentifier: async (ctx) => ctx.userId ?? (await getClientIp()),
    },
    async (ctx, routeContext) => {
        const { id: dropId, fileId } = await routeContext.params
        // An upload token, when sent, is what authorizes the abort (guest and
        // form uploads); an invalid one is rejected before any database read.
        let scope: OwnerScope | null
        if (ctx.request.headers.get("x-upload-token")) {
            const access = await resolveTokenUploadAccess(ctx.request, dropId)
            if (!access) throw new UnauthorizedError("Invalid upload token")
            scope = scopeForTokenUploadAccess(access)
        } else {
            scope = scopeFromContext(ctx)
        }

        const { upload_id } = await parseJsonBody(ctx.request, abortDropFileSchema)
        await abortFileUpload(dropId, fileId, upload_id, scope)
        return apiDeleted(fileId, ctx.requestId)
    },
)
