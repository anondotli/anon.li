import "client-only"

import { z } from "zod"

import { MAX_CHUNKS_PER_FILE } from "@/lib/constants"

const identifierSchema = z.string().min(1).max(2_048)
const uploadTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

/**
 * The browser side of the upload endpoints guest drops and form attachments
 * share: request bodies in wire (snake_case) form, and strict readers for the
 * `data` of the two responses that hand out upload capabilities — an upload
 * target (POST /api/v1/drop for guests, POST /api/v1/form/:id/upload-token)
 * and a provisioned file (POST /api/v1/drop/:id/file), whose presigned URLs
 * must be safe to PUT to.
 */

export interface FileToProvision {
    size: number
    encryptedName: string
    iv: string
    mimeType: string
    chunkCount: number
    chunkSize: number
    /** Form attachments name the question the file answers. */
    formFieldId?: string
}

export interface FinishedFile {
    fileId: string
    chunks: { chunkIndex: number; etag: string }[]
}

/** The body of POST /api/v1/drop/:id/file. */
export function provisionFileBody(file: FileToProvision) {
    return {
        size: file.size,
        encrypted_name: file.encryptedName,
        iv: file.iv,
        mime_type: file.mimeType,
        chunk_count: file.chunkCount,
        chunk_size: file.chunkSize,
        ...(file.formFieldId !== undefined && { form_field_id: file.formFieldId }),
    }
}

/** The body of PATCH /api/v1/drop/:id?action=finish. */
export function finishDropBody(files: FinishedFile[]) {
    return {
        files: files.map((file) => ({
            file_id: file.fileId,
            chunks: file.chunks.map((chunk) => ({ chunk_index: chunk.chunkIndex, etag: chunk.etag })),
        })),
    }
}

const uploadTargetSchema = z
    .object({
        drop_id: z.string().min(1).max(64),
        upload_token: uploadTokenSchema,
        expires_at: z.iso.datetime().nullable(),
    })
    .passthrough()

const provisionedFileSchema = z
    .object({
        file_id: z.string().min(1).max(64),
        upload_id: identifierSchema,
        upload_urls: z.record(z.string(), z.string().min(1).max(16_384)),
    })
    .strict()

export interface UploadTargetResponse {
    dropId: string
    uploadToken: string
    expiresAt: string | null
}

export interface ProvisionedFileResponse {
    fileId: string
    s3UploadId: string
    uploadUrls: Record<number, string>
}

export function parseUploadTargetResponse(data: unknown): UploadTargetResponse {
    const parsed = uploadTargetSchema.safeParse(data)
    if (!parsed.success) throw new Error("Server returned an invalid upload token response")

    return {
        dropId: parsed.data.drop_id,
        uploadToken: parsed.data.upload_token,
        expiresAt: parsed.data.expires_at,
    }
}

export function parseProvisionedFileResponse(data: unknown, expectedChunkCount: number): ProvisionedFileResponse {
    if (
        !Number.isSafeInteger(expectedChunkCount) ||
        expectedChunkCount < 1 ||
        expectedChunkCount > MAX_CHUNKS_PER_FILE
    ) {
        throw new Error("Invalid expected upload chunk count")
    }

    const parsed = provisionedFileSchema.safeParse(data)
    if (!parsed.success) throw new Error("Server returned an invalid file upload response")

    const entries = Object.entries(parsed.data.upload_urls)
    if (entries.length !== expectedChunkCount) {
        throw new Error("Server returned an incomplete file upload response")
    }

    const uploadUrls: Record<number, string> = {}
    for (const [rawPartNumber, rawUrl] of entries) {
        const partNumber = Number(rawPartNumber)
        if (!Number.isSafeInteger(partNumber) || partNumber < 1 || partNumber > expectedChunkCount) {
            throw new Error("Server returned an invalid file upload response")
        }

        let url: URL
        try {
            url = new URL(rawUrl)
        } catch {
            throw new Error("Server returned an invalid file upload response")
        }
        const isLocalHttp =
            url.protocol === "http:" &&
            (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]")
        if (url.protocol !== "https:" && !isLocalHttp) {
            throw new Error("Server returned an unsafe file upload URL")
        }
        uploadUrls[partNumber] = url.toString()
    }

    for (let partNumber = 1; partNumber <= expectedChunkCount; partNumber++) {
        if (!uploadUrls[partNumber]) {
            throw new Error("Server returned an incomplete file upload response")
        }
    }

    return {
        fileId: parsed.data.file_id,
        s3UploadId: parsed.data.upload_id,
        uploadUrls,
    }
}
