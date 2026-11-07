"use server"

import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import type { z } from "zod"

import { type ActionState, runScopedAction } from "@/lib/api/safe-action"
import type { DropMetadata } from "@/lib/drop/api.client"
import { getPublicDropMetadata } from "@/lib/drop/metadata"
import { ApiError, type UpgradeRequiredDetails } from "@/lib/errors"
import { rateLimit, getClientIp } from "@/lib/infra/rate-limit"
import { buildMultipartUploadParts, getChunkPresignedUrls } from "@/lib/infra/storage"
import { createLogger } from "@/lib/logger"
import { preparePublicDropDownload } from "@/lib/services/drop/download"
import { storeNewDropOwnerKey } from "@/lib/services/drop/owner-key"
import { recordAccessEvent } from "@/lib/services/drop/recipient"
import {
    DropService,
    type CreatedRecipient,
    type RecipientListItem,
    type AccessEventItem,
} from "@/lib/services/drop/service"
import {
    addFileActionSchema,
    addRecipientsSchema,
    createDropActionSchema,
    finishDropActionSchema,
} from "@/lib/validations/drop"

const logger = createLogger("DropActions")

// ============================================================================
// Types for Drop List
// ============================================================================

interface DropFileData {
    id: string
    encryptedName: string
    size: string
    mimeType: string
    iv: string
}

export interface DropData {
    id: string
    encryptedTitle: string | null
    iv: string
    downloads: number
    maxDownloads: number | null
    expiresAt: string | null
    customKey: boolean
    hideBranding: boolean
    disabled: boolean
    takenDown: boolean
    takedownReason: string | null
    uploadComplete: boolean
    restrictToRecipients: boolean
    createdAt: string
    files: DropFileData[]
    fileCount: number
    totalSize: string
}

export interface StorageData {
    used: string
    limit: string
}

// ============================================================================
// Schemas
// ============================================================================

// ============================================================================
// Response Types
// ============================================================================

export type CreateDropActionResult = {
    error?: string
    code?: string
    upgrade?: UpgradeRequiredDetails
    dropId?: string
    expiresAt?: string | null
}

export type AddFileActionResult = {
    error?: string
    code?: string
    upgrade?: UpgradeRequiredDetails
    fileId?: string
    s3UploadId?: string
    uploadUrls?: Record<number, string>
}

export type FinishDropActionResult = {
    error?: string
    success?: boolean
}

// ============================================================================
// Server Actions for Upload Flow
// ============================================================================

/**
 * Create a new drop (collection for grouping files).
 * Requires authentication.
 */
export async function createDropAction(input: z.infer<typeof createDropActionSchema>): Promise<CreateDropActionResult> {
    const result = await runScopedAction(
        { schema: createDropActionSchema, data: input, rateLimitKey: "dropCreate" },
        async (validated, scope): Promise<CreateDropActionResult> => {
            // orgKeyGeneration is stripped from the client payload but ignored —
            // the trusted server scope decides org-ownership and resolves the org
            // key generation authoritatively (see storeNewDropOwnerKey).
            const { wrappedKey, vaultId, vaultGeneration, orgKeyGeneration: _ignoredOrgGen, ...dropInput } = validated

            const result = await DropService.createDrop(scope, dropInput)

            // Rolls the drop back when the owner key can't be stored.
            const keyStored = await storeNewDropOwnerKey(scope, result.dropId, { wrappedKey, vaultId, vaultGeneration })
            if (!keyStored) {
                return { error: "Failed to store drop encryption key" }
            }

            return {
                dropId: result.dropId,
                expiresAt: result.expiresAt?.toISOString() || null,
            }
        },
    )

    if (result.error) return { error: result.error, code: result.code, upgrade: result.upgrade }
    return result.data ?? { error: "Failed to create drop" }
}

/**
 * Add a file to an existing drop.
 * Returns presigned URLs for chunk uploads.
 */
export async function addFileToDropAction(input: z.infer<typeof addFileActionSchema>): Promise<AddFileActionResult> {
    const result = await runScopedAction(
        { schema: addFileActionSchema, data: input, rateLimitKey: "fileUploadAuth" },
        async (validated, scope): Promise<AddFileActionResult> => {
            const uploadParts = buildMultipartUploadParts(validated.size, validated.chunkSize, validated.chunkCount)
            const result = await DropService.addFile(scope, validated)

            let uploadUrls: Record<number, string>
            try {
                uploadUrls = await getChunkPresignedUrls(result.storageKey, result.s3UploadId, uploadParts)
            } catch (error) {
                // The client has not received fileId/uploadId yet, so only the
                // server can release this reservation when batch signing fails.
                await DropService.rollbackProvisionedFile(result)
                throw error
            }

            return {
                fileId: result.fileId,
                s3UploadId: result.s3UploadId,
                uploadUrls,
            }
        },
    )

    if (result.error) return { error: result.error, code: result.code, upgrade: result.upgrade }
    return result.data ?? { error: "Failed to add file" }
}

/**
 * Batch finalize a drop: record all chunks, complete all files, complete the drop.
 * Replaces three sequential round-trips with one.
 */
export async function finishDropAction(input: z.infer<typeof finishDropActionSchema>): Promise<FinishDropActionResult> {
    const result = await runScopedAction(
        { schema: finishDropActionSchema, data: input, rateLimitKey: "dropOps" },
        async (validated, scope): Promise<FinishDropActionResult> => {
            const { dropId, files } = validated

            await DropService.finishDrop(dropId, files, scope)

            revalidatePath("/dashboard/drop")
            return { success: true }
        },
    )

    if (result.error) return { error: result.error }
    return result.data ?? { error: "Failed to finish drop" }
}

/**
 * Toggles the disabled state of a drop (link revocation).
 * When disabled, the download link will not work.
 */
export async function toggleDropAction(dropId: string): Promise<ActionState<{ disabled: boolean }>> {
    return runScopedAction({ rateLimitKey: "dropOps" }, async (_, scope) => {
        const disabled = await DropService.toggleDrop(dropId, scope)
        revalidatePath("/dashboard/drop")
        return { disabled }
    })
}

/**
 * Deletes a drop and all its files permanently.
 */
export async function deleteDropAction(dropId: string): Promise<ActionState> {
    return runScopedAction({ rateLimitKey: "dropOps" }, async (_, scope) => {
        await DropService.deleteDrop(dropId, scope)
        revalidatePath("/dashboard/drop")
    })
}

// ============================================================================
// Server Actions for Recipients & Access Log
// ============================================================================

export type AddRecipientsActionResult = {
    error?: string
    code?: string
    upgrade?: UpgradeRequiredDetails
    recipients?: CreatedRecipient[]
}

/**
 * Add named recipients to a drop (and optionally restrict downloads to them).
 * Returns each recipient's raw access token ONCE so the client can build the
 * share link with the decryption key in the fragment — the server never sees it.
 */
export async function addDropRecipientsAction(
    input: z.infer<typeof addRecipientsSchema>,
): Promise<AddRecipientsActionResult> {
    const result = await runScopedAction(
        { schema: addRecipientsSchema, data: input, rateLimitKey: "dropOps" },
        async (validated, scope): Promise<AddRecipientsActionResult> => {
            const recipients = await DropService.addRecipients(
                scope,
                validated.dropId,
                validated.recipients.map((r) => ({
                    email: r.email,
                    label: r.label ?? null,
                    maxDownloads: r.maxDownloads ?? null,
                    expiresAt: r.expiresAt ? new Date(r.expiresAt) : null,
                })),
                { restrict: validated.restrict, notify: validated.notify },
            )
            revalidatePath("/dashboard/drop")
            return { recipients }
        },
    )

    if (result.error) return { error: result.error, code: result.code, upgrade: result.upgrade }
    return result.data ?? { error: "Failed to add recipients" }
}

/** List a drop's recipients (owner only). */
export async function listDropRecipientsAction(
    dropId: string,
): Promise<ActionState<{ recipients: RecipientListItem[] }>> {
    return runScopedAction({ rateLimitKey: "dropOps" }, async (_, scope) => {
        const recipients = await DropService.listRecipients(scope, dropId)
        return { recipients }
    })
}

/** Revoke a single recipient's future access (owner only). */
export async function revokeDropRecipientAction(dropId: string, recipientId: string): Promise<ActionState> {
    return runScopedAction({ rateLimitKey: "dropOps" }, async (_, scope) => {
        await DropService.revokeRecipient(scope, dropId, recipientId)
        revalidatePath("/dashboard/drop")
    })
}

/** List a drop's per-download access log (owner only; requires accessLogs entitlement). */
export async function listDropAccessEventsAction(dropId: string): Promise<ActionState<{ events: AccessEventItem[] }>> {
    return runScopedAction({ rateLimitKey: "dropOps" }, async (_, scope) => {
        const events = await DropService.listAccessEvents(scope, dropId)
        return { events }
    })
}

// ============================================================================
// Server Actions for Download Flow
// ============================================================================

export type GetDropActionResult = {
    error?: string
    drop?: DropMetadata
}

export type RecordDownloadActionResult = {
    error?: string
    downloadUrls?: Record<string, string>
}

/**
 * Get drop metadata for the public download page.
 * No auth required - rate-limited by IP.
 */
export async function getDropAction(dropId: string): Promise<GetDropActionResult> {
    try {
        // Rate limiting by IP
        const clientIp = await getClientIp()
        const rateLimited = await rateLimit("dropMetadata", clientIp)
        if (rateLimited) {
            return { error: "Too many requests. Please try again later." }
        }

        if (!dropId || typeof dropId !== "string" || dropId.length < 1) {
            return { error: "Invalid drop ID" }
        }

        const drop = await getPublicDropMetadata(dropId)
        if (!drop) {
            return { error: "Drop not found" }
        }

        return { drop }
    } catch (error) {
        // Unavailable drops (taken down, disabled, still uploading, expired)
        // throw typed errors whose messages are written for the visitor.
        if (error instanceof ApiError && error.statusCode < 500) {
            return { error: error.message }
        }
        logger.error("getDropAction error", error)
        return { error: "Failed to load drop" }
    }
}

/**
 * Record a download and return signed URLs for all files.
 * No auth required - rate-limited by IP.
 */
export async function recordDownloadAction(
    dropId: string,
    recipientToken?: string,
): Promise<RecordDownloadActionResult> {
    try {
        // Rate limiting by IP
        const clientIp = await getClientIp()
        const rateLimited = await rateLimit("dropDownload", clientIp)
        if (rateLimited) {
            return { error: "Too many requests. Please try again later." }
        }

        if (!dropId || typeof dropId !== "string" || dropId.length < 1) {
            return { error: "Invalid drop ID" }
        }

        const download = await preparePublicDropDownload(dropId, recipientToken ?? null)
        if ("error" in download) {
            return { error: download.error }
        }

        // Owner-facing access log: one event for the whole-drop (ZIP) download.
        const userAgent = (await headers()).get("user-agent")
        void recordAccessEvent({
            dropId,
            recipientId: download.recipientId,
            eventType: "zip_all",
            ip: clientIp,
            userAgent,
        })

        return { downloadUrls: download.downloadUrls }
    } catch (error) {
        logger.error("recordDownloadAction error", error)
        return { error: "Failed to record download" }
    }
}
