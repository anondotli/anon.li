/**
 * GET /api/v1/drop/[id]/file/[fileId]
 * Validate access and redirect to a presigned R2 download URL.
 * Blob bytes never touch our servers.
 *
 * DELETE /api/v1/drop/[id]/file/[fileId]
 * Abort a multipart upload (merged from file/[fileId]/abort)
 */

import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"

import { apiError, ErrorCodes } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import type { OwnerScope } from "@/lib/auth/ownership"
import { getClientIp } from "@/lib/infra/rate-limit"
import { downloadDropFile } from "@/lib/services/drop/download"
import { recordAccessEvent } from "@/lib/services/drop/recipient"
import { abortFileUpload } from "@/lib/services/drop/upload"
import { resolveTokenUploadAccess, scopeForTokenUploadAccess } from "@/lib/services/form/upload"

/** Per-recipient access token: header (set by the web client) or `?r=` fallback. */
function getRecipientToken(request: NextRequest): string | null {
    return request.headers.get("x-drop-recipient") ?? new URL(request.url).searchParams.get("r")
}

interface RouteParams {
    params: Promise<{
        id: string
        fileId: string
    }>
}

export const dynamic = "force-dynamic"

const abortSchema = z.object({
    s3UploadId: z.string(),
})

export const GET = withPolicy<RouteParams>(
    {
        auth: "none",
        rateLimit: "download",
        rateLimitIdentifier: async () => getClientIp(),
    },
    async (ctx, routeContext) => {
        const { id: dropId, fileId } = await routeContext.params
        const request = ctx.request as NextRequest

        const rangeHeader = request.headers.get("Range")
        const download = await downloadDropFile(dropId, fileId, getRecipientToken(request), {
            isResumeRange: Boolean(rangeHeader) && rangeHeader !== "bytes=0-",
        })
        if (!download.ok) {
            if (download.reason === "taken_down") {
                return new NextResponse("This content has been removed.", { status: 451 })
            }
            if (download.reason === "limit_reached") {
                return new NextResponse("Download limit reached.", { status: 404 })
            }
            return new NextResponse("This file is not available.", { status: 404 })
        }

        // Counting model (intentional): this route spends one download per file
        // fetched; POST /api/v1/drop/[id]/download ("download all") spends one
        // for the whole drop.
        if (download.counted) {
            void recordAccessEvent({
                dropId,
                recipientId: download.recipientId,
                fileId,
                eventType: "download",
                ip: await getClientIp(),
                userAgent: request.headers.get("user-agent"),
            })
        }
        const presignedUrl = download.url

        // The browser client asks for JSON so it can make a fresh, credential-
        // free request to R2. A cross-origin redirect could otherwise forward
        // X-Drop-Recipient to the storage endpoint. Preserve redirect behavior
        // for simple link/API clients that do not request JSON.
        const wantsJson =
            request.headers.get("accept")?.includes("application/json") || request.headers.has("x-drop-recipient")
        if (wantsJson) {
            return NextResponse.json(
                { url: presignedUrl },
                {
                    headers: {
                        "Cache-Control": "no-store, no-cache, must-revalidate",
                        "Referrer-Policy": "no-referrer",
                    },
                },
            )
        }

        return NextResponse.redirect(presignedUrl, {
            status: 302,
            headers: {
                "Cache-Control": "no-store, no-cache, must-revalidate",
                // Defense in depth: never leak a `?r=` token to R2 via Referer.
                "Referrer-Policy": "no-referrer",
            },
        })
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
            if (!access) {
                return apiError("Unauthorized", ErrorCodes.UNAUTHORIZED, ctx.requestId, 401)
            }
            scope = scopeForTokenUploadAccess(access)
        } else if (ctx.userId) {
            scope = scopeFromContext(ctx)
        } else {
            return apiError("Unauthorized", ErrorCodes.UNAUTHORIZED, ctx.requestId, 401)
        }

        const body = await ctx.request.json().catch(() => null)
        const validation = abortSchema.safeParse(body)

        if (!validation.success) {
            return apiError("Invalid request body", ErrorCodes.VALIDATION_ERROR, ctx.requestId, 400)
        }

        await abortFileUpload(dropId, fileId, validation.data.s3UploadId, scope)
        return NextResponse.json({ success: true })
    },
)
