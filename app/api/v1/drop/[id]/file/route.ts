/**
 * POST /api/v1/drop/:id/file — provision an encrypted file's multipart upload
 *
 * Answers with the file id, the storage upload id and a presigned URL per
 * part; the browser uploads ciphertext straight to storage.
 *
 * Authentication: API key or session, or an upload token (X-Upload-Token)
 * for guest and form-attachment drops.
 */

import { enforceRateLimit } from "@/lib/api/rate-limit"
import { parseJsonBody } from "@/lib/api/request"
import { apiCreated } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { addDropFileSchema } from "@/lib/api/v1/drop"
import type { OwnerScope } from "@/lib/auth/ownership"
import { UnauthorizedError } from "@/lib/errors"
import { getClientIp } from "@/lib/infra/rate-limit"
import { buildMultipartUploadParts, getChunkPresignedUrls } from "@/lib/infra/storage"
import { DropService } from "@/lib/services/drop/service"
import {
    getFormUploadQuotaOverride,
    resolveTokenUploadAccess,
    scopeForTokenUploadAccess,
    validateFormDropFile,
} from "@/lib/services/form/upload"

interface RouteParams {
    params: Promise<{ id: string }>
}

export const POST = withPolicy<RouteParams>(
    {
        auth: "optional_api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        checkBan: "upload",
        rateLimit: "fileUploadAuth",
        rateLimitIdentifier: async (ctx) => ctx.userId ?? (await getClientIp()),
    },
    async (ctx, routeContext) => {
        const { id: dropId } = await routeContext.params

        // Guests also pass the stricter per-IP fileUpload limiter.
        if (!ctx.userId) {
            const limited = await enforceRateLimit(ctx, "fileUpload", await getClientIp())
            if (limited) return limited
        }

        // An upload token acts in its owner's scope (the form owner's, for a
        // form attachment); otherwise the signed-in caller's scope applies.
        let scope: OwnerScope | null
        let formId: string | null = null
        if (ctx.request.headers.get("x-upload-token")) {
            const access = await resolveTokenUploadAccess(ctx.request, dropId)
            if (!access) throw new UnauthorizedError("Invalid upload token")
            scope = scopeForTokenUploadAccess(access)
            formId = access.formId
        } else {
            scope = scopeFromContext(ctx)
        }

        const { formFieldId, ...file } = await parseJsonBody(ctx.request, addDropFileSchema)
        const uploadParts = buildMultipartUploadParts(file.size, file.chunkSize, file.chunkCount)

        // Form-token uploads act under the form owner's scope but are made by
        // anonymous visitors, so they get the form's quota instead of touching
        // the owner's own incomplete-drop allowance.
        let result: Awaited<ReturnType<typeof DropService.addFile>>
        if (formId) {
            await validateFormDropFile(formId, {
                dropId,
                fieldId: formFieldId,
                size: file.size,
                mimeType: file.mimeType,
                chunkCount: file.chunkCount,
            })
            const quotaOverride = await getFormUploadQuotaOverride(formId)
            result = await DropService.addFile(scope, { dropId, ...file }, { tokenAuthorized: true, quotaOverride })
        } else {
            result = await DropService.addFile(scope, { dropId, ...file })
        }

        let uploadUrls: Record<number, string>
        try {
            uploadUrls = await getChunkPresignedUrls(result.storageKey, result.s3UploadId, uploadParts)
        } catch (error) {
            // No identifiers have reached the client, so compensate here or the
            // multipart upload and ciphertext quota would remain stranded.
            await DropService.rollbackProvisionedFile(result)
            throw error
        }

        const response = apiCreated(
            { file_id: result.fileId, upload_id: result.s3UploadId, upload_urls: uploadUrls },
            ctx.requestId,
        )
        response.headers.set("Referrer-Policy", "no-referrer")
        return response
    },
)
