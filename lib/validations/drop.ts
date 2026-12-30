import { z } from "zod"

import {
    AUTH_TAG_SIZE,
    MAX_CHUNKS_PER_FILE,
    MAX_DROP_ENCRYPTED_FILE_SIZE,
    MAX_DROP_PLAINTEXT_FILE_SIZE,
    MAX_MULTIPART_PART_SIZE,
    MIN_MULTIPART_PART_SIZE,
} from "@/lib/constants"
import { BLOCKED_MIME_TYPE_PATTERN, MIME_TYPE_PATTERN } from "@/lib/drop/mime"
import { plaintextSizeFromEncrypted } from "@/lib/drop/size"
import { aesGcmIvSchema } from "@/lib/validations/encoding"
import { addProblems, type FieldProblem } from "@/lib/validations/problems"
import { orgKeyFields, vaultGenerationSchema, vaultIdSchema, wrappedDropKeySchema } from "@/lib/vault/validation"

/**
 * Drop request validation shared by the server actions (camelCase, below)
 * and the v1 API's snake_case wire schemas (lib/api/v1/drop.ts), which reuse
 * these field validators and cross-field checks.
 */

// ─── Files ───────────────────────────────────────────────────────────────────

export const dropFileFields = {
    // `size` is encrypted bytes. The bounded allowance covers at most one
    // 16-byte AES-GCM tag for every protocol-valid part.
    size: z.number().int().positive().max(MAX_DROP_ENCRYPTED_FILE_SIZE),
    encryptedName: z.string().min(1).max(2048),
    iv: aesGcmIvSchema,
    mimeType: z
        .string()
        .min(1)
        .max(200)
        .regex(MIME_TYPE_PATTERN, "Invalid MIME type format")
        .refine((type) => !BLOCKED_MIME_TYPE_PATTERN.test(type), "This MIME type is not allowed"),
    chunkCount: z.number().int().positive().max(MAX_CHUNKS_PER_FILE),
    chunkSize: z.number().int().positive(),
}

/** Whether a declared file's size, part size and part count agree. */
export function dropFileProblems(file: {
    size: number
    chunkCount: number
    chunkSize: number
}): FieldProblem<"size" | "chunkSize">[] {
    const problems: FieldProblem<"size" | "chunkSize">[] = []
    const encryptedChunkSize = file.chunkSize + AUTH_TAG_SIZE
    if (file.chunkCount > 1 && file.chunkSize < MIN_MULTIPART_PART_SIZE) {
        problems.push({ field: "chunkSize", message: "Chunk size must be at least 5MB for multi-part uploads" })
    }
    if (encryptedChunkSize > MAX_MULTIPART_PART_SIZE) {
        problems.push({ field: "chunkSize", message: "Chunk size must be below 5GB" })
    }
    const min = (file.chunkCount - 1) * encryptedChunkSize + (AUTH_TAG_SIZE + 1)
    const max = file.chunkCount * encryptedChunkSize
    if (file.size < min || file.size > max) {
        problems.push({ field: "size", message: "Declared size is inconsistent with the chunk count and chunk size" })
    }
    const plaintextSize = plaintextSizeFromEncrypted(file.size, file.chunkCount)
    if (plaintextSize <= 0 || plaintextSize > MAX_DROP_PLAINTEXT_FILE_SIZE) {
        problems.push({ field: "size", message: "Plaintext file size exceeds the 250 GiB limit" })
    }
    return problems
}

/** Add a file to a drop from the dashboard. */
export const addFileActionSchema = z
    .object({
        dropId: z.string().min(1).max(64),
        ...dropFileFields,
    })
    .strict()
    .superRefine((file, ctx) => addProblems(ctx, dropFileProblems(file)))

// ─── Recipients ──────────────────────────────────────────────────────────────

/**
 * A single drop recipient. The decryption key is never sent here — the server
 * only mints an access token; the client assembles the share link with the key.
 */
export const dropRecipientFields = {
    email: z.email().max(254),
    label: z.string().max(120).optional(),
    maxDownloads: z.number().int().positive().max(100_000).optional(),
    expiresAt: z.iso.datetime().optional(),
}

export const MAX_RECIPIENTS_PER_REQUEST = 50

export const NO_RECIPIENT_CHANGE_MESSAGE = "Provide at least one recipient or change the restriction setting"

/** Add recipients to a drop and/or toggle "restrict downloads to named recipients". */
export const addRecipientsSchema = z
    .object({
        dropId: z.string().min(1),
        recipients: z.array(z.object(dropRecipientFields).strict()).max(MAX_RECIPIENTS_PER_REQUEST).default([]),
        restrict: z.boolean().optional(),
        /** Email each new recipient their keyless access link (never carries the key). */
        notify: z.boolean().optional(),
    })
    .strict()
    .refine((d) => d.recipients.length > 0 || d.restrict !== undefined, {
        message: NO_RECIPIENT_CHANGE_MESSAGE,
        path: ["recipients"],
    })

// ─── Drop creation and completion ────────────────────────────────────────────

/** Encrypted drop metadata, shared by the server action and the REST API. */
export const dropMetadataFields = {
    iv: aesGcmIvSchema,
    encryptedTitle: z.string().max(1024).optional(),
    encryptedMessage: z.string().max(4096).optional(),
    expiry: z.number().int().min(1).max(30).optional(),
    maxDownloads: z.number().int().min(1).max(1_000_000).optional(),
    customKey: z.boolean().optional(),
    salt: z.string().length(43).optional(),
    customKeyData: z.string().min(70).max(512).optional(),
    customKeyIv: aesGcmIvSchema.optional(),
    hideBranding: z.boolean().optional(),
    notifyOnDownload: z.boolean().optional(),
    fileCount: z.number().int().min(1).max(50).optional(),
}

/** A password-protected drop must carry its salt, wrapped key and IV. */
export function customKeyProblems(drop: {
    customKey?: boolean
    salt?: string
    customKeyData?: string
    customKeyIv?: string
}): FieldProblem<"customKey">[] {
    return drop.customKey && !(drop.salt && drop.customKeyData && drop.customKeyIv)
        ? [{ field: "customKey", message: "Custom key drops must include salt, encrypted key, and IV" }]
        : []
}

/** A drop key wrapped to the creator's vault, or to the team key at `orgKeyGeneration`. */
export const dropOwnerKeyFields = {
    wrappedKey: wrappedDropKeySchema,
    vaultId: vaultIdSchema,
    vaultGeneration: vaultGenerationSchema,
    orgKeyGeneration: vaultGenerationSchema.optional(),
}

/**
 * Create a drop from the dashboard. The owner key is always present: the drop
 * key is wrapped to the creator's vault, or to the team key that `orgKeyFields`
 * name for org-context drops. The trusted scope (not these fields) decides org
 * ownership.
 */
export const createDropActionSchema = z
    .object({
        ...dropMetadataFields,
        ...dropOwnerKeyFields,
        ...orgKeyFields,
    })
    .superRefine((drop, ctx) => addProblems(ctx, customKeyProblems(drop)))

export const MAX_FINISHED_FILES = 50

/** One finished part of a multipart upload: its 0-based index and the ETag storage returned. */
export const finishedChunkFields = {
    chunkIndex: z.number().int().min(0),
    etag: z.string().min(1).max(256),
}

export const finishedFileIdSchema = z.string().min(1).max(64)

/** Complete a drop's multipart uploads from the dashboard. */
export const finishDropActionSchema = z
    .object({
        dropId: z.string().min(1).max(64),
        files: z
            .array(
                z
                    .object({
                        fileId: finishedFileIdSchema,
                        chunks: z.array(z.object(finishedChunkFields).strict()).min(1).max(MAX_CHUNKS_PER_FILE),
                    })
                    .strict(),
            )
            .min(1)
            .max(MAX_FINISHED_FILES),
    })
    .strict()
