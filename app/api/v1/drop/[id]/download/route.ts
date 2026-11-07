/**
 * POST /api/v1/drop/[id]/download
 * Record a download and get signed URLs for all files
 */

import { NextResponse } from "next/server"

import { apiError, ErrorCodes } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import { getClientIp } from "@/lib/infra/rate-limit"
import { getPresignedDownloadUrl, LIMITED_DROP_PRESIGNED_URL_EXPIRES } from "@/lib/infra/storage"
import { prisma } from "@/lib/prisma"
import { resolveDownloadAccess, recordAccessEvent } from "@/lib/services/drop/recipient"
import { DropService } from "@/lib/services/drop/service"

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

        const drop = await prisma.drop.findUnique({
            where: { id: dropId },
            include: {
                files: { select: { id: true, storageKey: true } },
                uploadTokens: {
                    where: { formId: { not: null } },
                    select: { id: true },
                },
            },
        })

        if (!drop) {
            return apiError("Drop not found", ErrorCodes.NOT_FOUND, ctx.requestId, 404)
        }

        if (
            drop.disabled ||
            drop.takenDown ||
            drop.deletedAt ||
            !drop.uploadComplete ||
            drop.formStagingId ||
            drop.uploadTokens.length > 0
        ) {
            return apiError("This drop is not available.", ErrorCodes.NOT_FOUND, ctx.requestId, 404)
        }

        if (drop.expiresAt && new Date() > drop.expiresAt) {
            return apiError("This drop has expired.", ErrorCodes.NOT_FOUND, ctx.requestId, 404)
        }

        // Per-recipient access gate (zero-knowledge: token gates ciphertext only).
        const recipientToken =
            ctx.request.headers.get("x-drop-recipient") ?? new URL(ctx.request.url).searchParams.get("r")
        const access = await resolveDownloadAccess(dropId, drop.restrictToRecipients, recipientToken)
        if (!access.allowed) {
            return apiError("This drop is not available.", ErrorCodes.NOT_FOUND, ctx.requestId, 404)
        }
        // Generate every URL before spending either allowance. Nothing is
        // returned until the subsequent atomic counter transaction commits.
        const expiresIn =
            drop.maxDownloads != null || access.recipientId != null ? LIMITED_DROP_PRESIGNED_URL_EXPIRES : undefined
        const downloadUrls: Record<string, string> = {}
        for (const file of drop.files) {
            downloadUrls[file.id] = await getPresignedDownloadUrl(file.storageKey, expiresIn)
        }

        const counted = await DropService.consumeDownload(dropId, access.recipientId)
        if (!counted) {
            return apiError("Download limit reached.", ErrorCodes.NOT_FOUND, ctx.requestId, 404)
        }

        // Owner-facing access log: one event for the whole-drop (ZIP) download.
        const userAgent = ctx.request.headers.get("user-agent")
        const clientIp = await getClientIp()
        void recordAccessEvent({
            dropId,
            recipientId: access.recipientId,
            eventType: "zip_all",
            ip: clientIp,
            userAgent,
        })

        return NextResponse.json(
            { success: true, downloadUrls },
            {
                headers: {
                    "Cache-Control": "no-store, max-age=0",
                    "Referrer-Policy": "no-referrer",
                },
            },
        )
    },
)
