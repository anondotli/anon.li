import { z } from "zod"

import {
    AUTH_TAG_SIZE,
    MAX_CHUNKS_PER_FILE,
    MAX_DROP_ENCRYPTED_FILE_SIZE,
    MAX_DROP_PLAINTEXT_FILE_SIZE,
    MIN_MULTIPART_PART_SIZE,
} from "@/lib/constants"
import { plaintextSizeFromEncrypted } from "@/lib/drop-size"
import { aesGcmIvSchema } from "@/lib/validations/encoding"
import { vaultGenerationSchema, vaultIdSchema, wrappedDropKeySchema } from "@/lib/vault/validation"

// Shared refinement validators
function chunkSizeValid(data: { chunkCount: number; chunkSize: number }) {
    if (data.chunkCount === 1) return true
    return data.chunkSize >= MIN_MULTIPART_PART_SIZE
}

function chunkConsistencyValid(data: { chunkCount: number; chunkSize: number; size: number }) {
    if (data.chunkCount === 1) return true
    const encryptedChunkSize = data.chunkSize + AUTH_TAG_SIZE
    const min = (data.chunkCount - 1) * encryptedChunkSize + (AUTH_TAG_SIZE + 1)
    const max = data.chunkCount * encryptedChunkSize
    return data.size >= min && data.size <= max
}

function plaintextSizeValid(data: { chunkCount: number; size: number }) {
    const plaintextSize = plaintextSizeFromEncrypted(data.size, data.chunkCount)
    return plaintextSize > 0 && plaintextSize <= MAX_DROP_PLAINTEXT_FILE_SIZE
}

const fileFields = {
    // `size` is encrypted bytes. The bounded allowance covers at most one
    // 16-byte AES-GCM tag for every protocol-valid part.
    size: z.number().int().positive().max(MAX_DROP_ENCRYPTED_FILE_SIZE),
    encryptedName: z.string().min(1).max(2048),
    iv: aesGcmIvSchema,
    mimeType: z
        .string()
        .min(1)
        .max(200)
        .regex(/^[\w\-]+\/[\w\-+.]+$/, "Invalid MIME type format")
        .refine(
            (v) =>
                !/^(text\/html|application\/javascript|application\/x-javascript|text\/javascript|application\/xhtml\+xml)$/i.test(
                    v,
                ),
            "This MIME type is not allowed",
        ),
    chunkCount: z.number().int().positive().max(MAX_CHUNKS_PER_FILE),
    chunkSize: z.number().int().positive(),
}

/**
 * Schema for the API route — dropId comes from path params, not the body.
 * Used by: app/api/v1/drop/[id]/file/route.ts
 */
export const addFileApiSchema = z
    .object(fileFields)
    .extend({
        formFieldId: z.string().min(1).max(64).optional(),
    })
    .strict()
    .refine(chunkSizeValid, {
        message: "Chunk size must be at least 5MB for multi-part uploads",
        path: ["chunkSize"],
    })
    .refine(chunkConsistencyValid, {
        message: "Declared size is inconsistent with chunkCount and chunkSize",
        path: ["size"],
    })
    .refine(plaintextSizeValid, {
        message: "Plaintext file size exceeds the 250 GiB limit",
        path: ["size"],
    })

/**
 * Schema for the server action — dropId is included in the request body.
 * Used by: actions/drop.ts
 */
export const addFileActionSchema = z
    .object({
        dropId: z.string().min(1).max(64),
        ...fileFields,
    })
    .strict()
    .refine(chunkSizeValid, {
        message: "Chunk size must be at least 5MB for multi-part uploads",
        path: ["chunkSize"],
    })
    .refine(chunkConsistencyValid, {
        message: "Declared size is inconsistent with chunkCount and chunkSize",
        path: ["size"],
    })
    .refine(plaintextSizeValid, {
        message: "Plaintext file size exceeds the 250 GiB limit",
        path: ["size"],
    })

/**
 * A single drop recipient. The decryption key is never sent here — the server
 * only mints an access token; the client assembles the share link with the key.
 */
const recipientInputSchema = z
    .object({
        email: z.string().email().max(254),
        label: z.string().max(120).optional(),
        maxDownloads: z.number().int().positive().max(100_000).optional(),
        expiresAt: z.string().datetime().optional(),
    })
    .strict()

/**
 * Add recipients to a drop and/or toggle "restrict downloads to named recipients".
 * Used by: actions/drop.ts and app/api/v1/drop/[id]/recipients/route.ts
 */
export const addRecipientsSchema = z
    .object({
        dropId: z.string().min(1),
        recipients: z.array(recipientInputSchema).max(50).default([]),
        restrict: z.boolean().optional(),
        /** Email each new recipient their keyless access link (never carries the key). */
        notify: z.boolean().optional(),
    })
    .strict()
    .refine((d) => d.recipients.length > 0 || d.restrict !== undefined, {
        message: "Provide at least one recipient or change the restriction setting",
        path: ["recipients"],
    })

// ─── Drop creation and completion ────────────────────────────────────────────

/** Encrypted drop metadata, shared by the server action and the REST API. */
const dropMetadataFields = {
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

function customKeyComplete(data: { customKey?: boolean; salt?: string; customKeyData?: string; customKeyIv?: string }) {
    return !data.customKey || (!!data.salt && !!data.customKeyData && !!data.customKeyIv)
}

const customKeyIssue = {
    message: "Custom key drops must include salt, encrypted key, and IV",
    path: ["customKey"],
}

/**
 * Create a drop from the dashboard. The owner key is always present: the drop
 * key is wrapped to the creator's vault, or to the org vault key at
 * `orgKeyGeneration` for org-context drops. The trusted scope (not
 * `orgKeyGeneration`) decides org ownership.
 * Used by: actions/drop.ts
 */
export const createDropActionSchema = z
    .object({
        ...dropMetadataFields,
        wrappedKey: wrappedDropKeySchema,
        vaultId: vaultIdSchema,
        vaultGeneration: vaultGenerationSchema,
        orgKeyGeneration: z.number().int().positive().optional(),
    })
    .refine(customKeyComplete, customKeyIssue)

/**
 * Create a drop through the REST API. Guests send a Turnstile token and no
 * owner key; signed-in callers may attach one.
 * Used by: app/api/v1/drop/route.ts
 */
export const createDropApiSchema = z
    .object({
        ...dropMetadataFields,
        turnstileToken: z.string().min(1).max(2048).optional(),
        ownerKey: z
            .object({
                wrappedKey: wrappedDropKeySchema,
                vaultId: vaultIdSchema,
                vaultGeneration: vaultGenerationSchema,
            })
            .optional(),
    })
    .refine(customKeyComplete, customKeyIssue)

const finishedFilesSchema = z
    .array(
        z
            .object({
                fileId: z.string().min(1).max(64),
                chunks: z
                    .array(
                        z
                            .object({
                                chunkIndex: z.number().int().min(0),
                                etag: z.string().min(1).max(256),
                            })
                            .strict(),
                    )
                    .min(1)
                    .max(MAX_CHUNKS_PER_FILE),
            })
            .strict(),
    )
    .min(1)
    .max(50)

/**
 * Complete a drop's multipart uploads.
 * Used by: app/api/v1/drop/[id]/route.ts (dropId from the path) and
 * actions/drop.ts (dropId in the body).
 */
export const finishDropApiSchema = z.object({ files: finishedFilesSchema }).strict()
export const finishDropActionSchema = z
    .object({
        dropId: z.string().min(1).max(64),
        files: finishedFilesSchema,
    })
    .strict()
