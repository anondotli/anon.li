import "client-only"

import {
    createDropAction,
    addFileToDropAction,
    finishDropAction,
    recordDownloadAction,
    type CreateDropActionResult,
    type AddFileActionResult,
    type FinishDropActionResult,
    type RecordDownloadActionResult,
} from "@/actions/drop"
import type { UpgradeRequiredDetails } from "@/lib/errors"

// Re-export uploadChunk from drop.client.ts - this still needs direct S3 upload
export { uploadChunk } from "./api.client"

// Re-export types from drop.client.ts for compatibility
export type { DropMetadata } from "./api.client"

export class UpgradeRequiredClientError extends Error {
    readonly details: UpgradeRequiredDetails
    constructor(message: string, details: UpgradeRequiredDetails) {
        super(message)
        this.name = "UpgradeRequiredClientError"
        this.details = details
    }
}

/**
 * Create a new drop using server action
 */
export async function createDrop(
    data: {
        iv: string
        encryptedTitle?: string
        encryptedMessage?: string
        expiry?: number
        maxDownloads?: number
        customKey?: boolean
        salt?: string
        customKeyData?: string
        customKeyIv?: string
        hideBranding?: boolean
        notifyOnDownload?: boolean
        fileCount?: number
        wrappedKey: string
        vaultId: string
        vaultGeneration: number
        orgKeyGeneration?: number
        orgKeyOrganizationId?: string
    },
    signal?: AbortSignal,
): Promise<{ dropId: string; expiresAt: string | null }> {
    // Check if aborted before calling action
    if (signal?.aborted) {
        throw new Error("Upload cancelled")
    }

    const result: CreateDropActionResult = await createDropAction(data)

    if (result.error) {
        if (result.code === "UPGRADE_REQUIRED" && result.upgrade) {
            throw new UpgradeRequiredClientError(result.error, result.upgrade)
        }
        // withOrgKeyGenerationRetry recognizes a rotated team key by its code.
        throw Object.assign(new Error(result.error), { code: result.code })
    }

    return {
        dropId: result.dropId!,
        expiresAt: result.expiresAt ?? null,
    }
}

/**
 * Add a file to a drop using server action
 */
export async function addFileToDrop(
    dropId: string,
    data: {
        size: number
        encryptedName: string
        iv: string
        mimeType: string
        chunkCount: number
        chunkSize: number
    },
    signal?: AbortSignal,
): Promise<{ fileId: string; s3UploadId: string; uploadUrls: Record<number, string> }> {
    // Check if aborted before calling action
    if (signal?.aborted) {
        throw new Error("Upload cancelled")
    }

    const result: AddFileActionResult = await addFileToDropAction({
        dropId,
        ...data,
    })

    if (result.error) {
        if (result.code === "UPGRADE_REQUIRED" && result.upgrade) {
            throw new UpgradeRequiredClientError(result.error, result.upgrade)
        }
        throw new Error(result.error)
    }

    return {
        fileId: result.fileId!,
        s3UploadId: result.s3UploadId!,
        uploadUrls: result.uploadUrls!,
    }
}

/**
 * Batch finalize a drop: record all chunks, complete all files, complete the drop.
 */
export async function finishDrop(
    dropId: string,
    files: { fileId: string; chunks: { chunkIndex: number; etag: string }[] }[],
    signal?: AbortSignal,
): Promise<void> {
    if (signal?.aborted) {
        throw new Error("Upload cancelled")
    }

    const result: FinishDropActionResult = await finishDropAction({
        dropId,
        files,
    })

    if (result.error) {
        throw new Error(result.error)
    }
}

// ============================================================================
// Download Flow (server action wrapper)
// ============================================================================

/**
 * Record a download and get signed URLs using server action
 */
export async function recordDownload(
    dropId: string,
    recipientToken?: string,
    signal?: AbortSignal,
): Promise<Record<string, string>> {
    if (signal?.aborted) {
        throw new Error("Request cancelled")
    }

    const result: RecordDownloadActionResult = await recordDownloadAction(dropId, recipientToken)

    if (result.error) {
        throw new Error(result.error)
    }

    return result.downloadUrls!
}
