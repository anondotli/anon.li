/**
 * Guest-mode drop upload: hits /api/v1/drop/* directly (bypassing server
 * actions, which require a session). All state lives in-memory on the client;
 * the upload token is returned by createDrop once and echoed back via the
 * X-Upload-Token header on every subsequent call. No cookies are involved.
 */

import { ApiResponseError, readApiData } from "@/lib/api/client"

import { UpgradeRequiredClientError } from "./actions.client"
import {
    finishDropBody,
    parseProvisionedFileResponse,
    parseUploadTargetResponse,
    provisionFileBody,
    type FileToProvision,
    type FinishedFile,
} from "./upload-wire.client"

interface GuestCreateDropInput {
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
    turnstileToken?: string
}

interface GuestCreateDropResult {
    dropId: string
    expiresAt: string | null
    uploadToken: string
}

interface GuestAddFileResult {
    fileId: string
    s3UploadId: string
    uploadUrls: Record<number, string>
}

/** A response's data; a plan-limit refusal becomes the UpgradeRequiredClientError the upload UI handles. */
async function readGuestResponse(response: Response, fallback: string): Promise<unknown> {
    try {
        return await readApiData(response, fallback)
    } catch (error) {
        if (error instanceof ApiResponseError && error.upgrade) {
            throw new UpgradeRequiredClientError(error.message, error.upgrade)
        }
        throw error
    }
}

export async function createGuestDrop(
    input: GuestCreateDropInput,
    signal?: AbortSignal,
): Promise<GuestCreateDropResult> {
    if (signal?.aborted) throw new Error("Upload cancelled")

    const response = await fetch("/api/v1/drop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({
            iv: input.iv,
            encrypted_title: input.encryptedTitle,
            encrypted_message: input.encryptedMessage,
            expiry: input.expiry,
            max_downloads: input.maxDownloads,
            custom_key: input.customKey,
            salt: input.salt,
            custom_key_data: input.customKeyData,
            custom_key_iv: input.customKeyIv,
            hide_branding: input.hideBranding,
            notify_on_download: input.notifyOnDownload,
            file_count: input.fileCount,
            turnstile_token: input.turnstileToken,
        }),
        signal,
    })

    const target = parseUploadTargetResponse(await readGuestResponse(response, "Unable to create the drop"))
    return { dropId: target.dropId, expiresAt: target.expiresAt, uploadToken: target.uploadToken }
}

export async function addFileToGuestDrop(
    dropId: string,
    input: FileToProvision,
    uploadToken: string,
    signal?: AbortSignal,
): Promise<GuestAddFileResult> {
    if (signal?.aborted) throw new Error("Upload cancelled")

    const response = await fetch(`/api/v1/drop/${dropId}/file`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Upload-Token": uploadToken,
        },
        credentials: "omit",
        body: JSON.stringify(provisionFileBody(input)),
        signal,
    })

    return parseProvisionedFileResponse(
        await readGuestResponse(response, "Unable to upload the file"),
        input.chunkCount,
    )
}

export async function finishGuestDrop(
    dropId: string,
    files: FinishedFile[],
    uploadToken: string,
    signal?: AbortSignal,
): Promise<void> {
    if (signal?.aborted) throw new Error("Upload cancelled")

    const response = await fetch(`/api/v1/drop/${dropId}?action=finish`, {
        method: "PATCH",
        headers: {
            "Content-Type": "application/json",
            "X-Upload-Token": uploadToken,
        },
        credentials: "omit",
        body: JSON.stringify(finishDropBody(files)),
        signal,
    })

    await readGuestResponse(response, "Unable to finish the upload")
}

export async function abortGuestFileUpload(
    dropId: string,
    fileId: string,
    s3UploadId: string,
    uploadToken: string,
): Promise<void> {
    await fetch(`/api/v1/drop/${dropId}/file/${fileId}`, {
        method: "DELETE",
        headers: {
            "Content-Type": "application/json",
            "X-Upload-Token": uploadToken,
        },
        credentials: "omit",
        body: JSON.stringify({ upload_id: s3UploadId }),
    }).catch(() => {
        // Best-effort cleanup only.
    })
}
