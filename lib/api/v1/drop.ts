import "server-only"

import { z } from "zod"

import { camelKeys, snakeKeys, toSnakeCase } from "@/lib/api/wire"
import { MAX_CHUNKS_PER_FILE } from "@/lib/constants"
import type { DropMetadata } from "@/lib/drop/api.client"
import type { CreatedRecipient, DropListItem, RecipientListItem } from "@/lib/services/drop/service"
import {
    customKeyProblems,
    dropFileFields,
    dropFileProblems,
    dropMetadataFields,
    dropOwnerKeyFields,
    dropRecipientFields,
    finishedChunkFields,
    finishedFileIdSchema,
    MAX_FINISHED_FILES,
    MAX_RECIPIENTS_PER_REQUEST,
    NO_RECIPIENT_CHANGE_MESSAGE,
} from "@/lib/validations/drop"
import { addProblems } from "@/lib/validations/problems"

/**
 * The v1 Drop contract: snake_case request schemas (built from the field
 * validators the server actions use, and parsed into the camelCase input the
 * Drop service takes) and the objects the routes return.
 */

// ─── Requests ────────────────────────────────────────────────────────────────

/** POST /drop. Guests send turnstile_token; signed-in callers may attach owner_key. */
export const createDropSchema = z
    .object({
        ...snakeKeys(dropMetadataFields),
        turnstile_token: z.string().min(1).max(2048).optional(),
        owner_key: z.object(snakeKeys(dropOwnerKeyFields)).strict().transform(camelKeys).optional(),
    })
    .strict()
    .transform(camelKeys)
    .superRefine((drop, ctx) => addProblems(ctx, customKeyProblems(drop), toSnakeCase))

/** POST /drop/:id/file. form_field_id is set by form attachment uploads. */
export const addDropFileSchema = z
    .object({
        ...snakeKeys(dropFileFields),
        form_field_id: z.string().min(1).max(64).optional(),
    })
    .strict()
    .transform(camelKeys)
    .superRefine((file, ctx) => addProblems(ctx, dropFileProblems(file), toSnakeCase))

/** PATCH /drop/:id?action=finish: complete every file's multipart upload, then the drop. */
export const finishDropSchema = z
    .object({
        files: z
            .array(
                z
                    .object({
                        file_id: finishedFileIdSchema,
                        chunks: z
                            .array(z.object(snakeKeys(finishedChunkFields)).strict().transform(camelKeys))
                            .min(1)
                            .max(MAX_CHUNKS_PER_FILE),
                    })
                    .strict()
                    .transform(camelKeys),
            )
            .min(1)
            .max(MAX_FINISHED_FILES),
    })
    .strict()

/** PATCH /drop/:id?action=complete takes no fields. */
export const completeDropSchema = z.object({}).strict().optional()

/** PATCH /drop/:id?action=toggle: set `disabled` (safe to retry), or omit it to flip the state. */
export const toggleDropSchema = z.object({ disabled: z.boolean().optional() }).strict().optional()

/** DELETE /drop/:id/file/:fileId: the upload_id the file was provisioned with. */
export const abortDropFileSchema = z.object({ upload_id: z.string().min(1).max(2048) }).strict()

/** POST /drop/:id/recipients. */
export const addDropRecipientsSchema = z
    .object({
        recipients: z
            .array(z.object(snakeKeys(dropRecipientFields)).strict().transform(camelKeys))
            .max(MAX_RECIPIENTS_PER_REQUEST)
            .default([]),
        restrict: z.boolean().optional(),
        notify: z.boolean().optional(),
    })
    .strict()
    .refine((body) => body.recipients.length > 0 || body.restrict !== undefined, {
        message: NO_RECIPIENT_CHANGE_MESSAGE,
        path: ["recipients"],
    })

// ─── Responses ───────────────────────────────────────────────────────────────

/** A drop in its owner's list. Titles and file names stay encrypted. */
export function serializeDropListItem(drop: DropListItem) {
    return {
        id: drop.id,
        encrypted_title: drop.encryptedTitle,
        iv: drop.iv,
        downloads: drop.downloads,
        max_downloads: drop.maxDownloads,
        expires_at: drop.expiresAt?.toISOString() ?? null,
        custom_key: drop.customKey,
        hide_branding: drop.hideBranding,
        disabled: drop.disabled,
        taken_down: drop.takenDown,
        takedown_reason: drop.takedownReason,
        upload_complete: drop.uploadComplete,
        file_count: drop.fileCount,
        total_size: drop.totalSize,
        created_at: drop.createdAt.toISOString(),
        files: drop.files.map((file) => ({
            id: file.id,
            encrypted_name: file.encryptedName,
            size: file.size,
            mime_type: file.mimeType,
            iv: file.iv,
        })),
    }
}

/** What a downloader needs to decrypt a drop: everything stays ciphertext. */
export function serializeDropMetadata(drop: DropMetadata) {
    return {
        id: drop.id,
        encrypted_title: drop.encryptedTitle,
        encrypted_message: drop.encryptedMessage,
        iv: drop.iv,
        custom_key: drop.customKey,
        salt: drop.salt,
        custom_key_data: drop.customKeyData,
        custom_key_iv: drop.customKeyIv,
        downloads: drop.downloads,
        max_downloads: drop.maxDownloads,
        expires_at: drop.expiresAt,
        hide_branding: drop.hideBranding,
        created_at: drop.createdAt,
        files: drop.files.map((file) => ({
            id: file.id,
            encrypted_name: file.encryptedName,
            size: file.size,
            mime_type: file.mimeType,
            iv: file.iv,
            chunk_size: file.chunkSize,
            chunk_count: file.chunkCount,
        })),
    }
}

export function serializeDropRecipient(recipient: RecipientListItem) {
    return {
        id: recipient.id,
        email: recipient.email,
        label: recipient.label,
        max_downloads: recipient.maxDownloads,
        downloads: recipient.downloads,
        expires_at: recipient.expiresAt?.toISOString() ?? null,
        revoked_at: recipient.revokedAt?.toISOString() ?? null,
        last_access_at: recipient.lastAccessAt?.toISOString() ?? null,
        created_at: recipient.createdAt.toISOString(),
    }
}

/** A newly added recipient, with the access token that is shown only once. */
export function serializeCreatedRecipient(recipient: CreatedRecipient) {
    return {
        id: recipient.id,
        email: recipient.email,
        label: recipient.label,
        access_token: recipient.token,
        notified: recipient.notified,
    }
}
