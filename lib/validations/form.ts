import { z } from "zod"

import { FormSchemaDoc } from "@/lib/form/schema"
import { aesGcmIvSchema } from "@/lib/validations/encoding"
import { addProblems, type FieldProblem } from "@/lib/validations/problems"

/**
 * Form request validation shared by the server actions (camelCase, below)
 * and the v1 API's snake_case wire schemas (lib/api/v1/form.ts), which reuse
 * these field validators and the password-field check.
 */

// 8 chars for new forms; 12-char legacy ids must keep resolving. Only these two
// formats were ever minted, so match them exactly rather than allowing a range.
export const FormId = z.string().regex(/^([a-z0-9]{8}|[a-z0-9]{12})$/, "invalid form id")
export const SubmissionId = z.string().regex(/^[a-z0-9]{14}$/, "invalid submission id")
const PublicKey = z.string().regex(/^[A-Za-z0-9_-]{87}$/, "invalid public key")
const Base64Url = z.string().regex(/^[A-Za-z0-9_-]+$/, "invalid base64url")
const Base64UrlSha256 = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "invalid verifier")

// Salt is 32 random bytes → 43 base64url chars, IV is 12 bytes → 16 base64url chars
// (matches cryptoService.generateSalt() / generateBaseIv()).
const saltSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const customKeyDataSchema = z.string().min(70).max(512)

const PASSWORD_FIELDS = ["salt", "customKeyData", "customKeyIv", "customKeyVerifier"] as const

/** A password-protected form must carry its salt, wrapped key, IV and verifier. */
export function formCustomKeyProblems(form: {
    customKey?: boolean
    salt?: string | null
    customKeyData?: string | null
    customKeyIv?: string | null
    customKeyVerifier?: string | null
}): FieldProblem<(typeof PASSWORD_FIELDS)[number]>[] {
    if (form.customKey !== true) return []
    return PASSWORD_FIELDS.filter((field) => !form[field]).map((field) => ({
        field,
        message: "Required for a password-protected form",
    }))
}

export const createFormFields = {
    title: z.string().min(1).max(300),
    description: z.string().max(2000).optional(),
    schema: FormSchemaDoc,
    publicKey: PublicKey,
    wrappedPrivateKey: z.string().min(32).max(2048),
    vaultGeneration: z.number().int().min(0),
    allowFileUploads: z.boolean().default(false),
    maxFileSizeOverride: z.number().int().positive().nullable().optional(),
    maxSubmissions: z.number().int().positive().max(1_000_000).nullable().optional(),
    closesAt: z.iso.datetime().nullable().optional(),
    hideBranding: z.boolean().default(false),
    notifyOnSubmission: z.boolean().default(true),
    customKey: z.boolean().default(false),
    salt: saltSchema.optional(),
    customKeyData: customKeyDataSchema.optional(),
    customKeyIv: aesGcmIvSchema.optional(),
    customKeyVerifier: Base64UrlSha256.optional(),
}

export const createFormSchema = z
    .object(createFormFields)
    .superRefine((form, ctx) => addProblems(ctx, formCustomKeyProblems(form)))

export const updateFormFields = {
    title: z.string().min(1).max(300).optional(),
    description: z.string().max(2000).nullable().optional(),
    schema: FormSchemaDoc.optional(),
    active: z.boolean().optional(),
    disabledByUser: z.boolean().optional(),
    allowFileUploads: z.boolean().optional(),
    maxFileSizeOverride: z.number().int().positive().nullable().optional(),
    maxSubmissions: z.number().int().positive().max(1_000_000).nullable().optional(),
    closesAt: z.iso.datetime().nullable().optional(),
    hideBranding: z.boolean().optional(),
    notifyOnSubmission: z.boolean().optional(),
    customKey: z.boolean().optional(),
    salt: saltSchema.nullable().optional(),
    customKeyData: customKeyDataSchema.nullable().optional(),
    customKeyIv: aesGcmIvSchema.nullable().optional(),
    customKeyVerifier: Base64UrlSha256.nullable().optional(),
}

export const updateFormSchema = z
    .object(updateFormFields)
    .strict()
    .superRefine((form, ctx) => addProblems(ctx, formCustomKeyProblems(form)))

export const customKeyProofSchema = Base64Url.min(1).max(512)

/** A hybrid-encrypted submission; anon.li stores the ciphertext and never sees the answers. */
export const submitFormFields = {
    ephemeralPubKey: PublicKey,
    iv: aesGcmIvSchema,
    encryptedPayload: Base64Url.min(1).max(5 * 1024 * 1024), // ~5MB cap before ciphertext is rejected
    attachedDropId: z.string().min(1).max(64).optional(),
    attachmentUploadToken: Base64UrlSha256.optional(),
    turnstileToken: z.string().min(1).max(2048).optional(),
    customKeyProof: customKeyProofSchema.optional(),
}

export const MAX_ATTACHMENT_MANIFEST_ENTRIES = 100

/** One uploaded attachment a submission claims, checked against the staging drop. */
export const attachmentManifestItemFields = {
    fieldId: z.string().min(1).max(64),
    fileId: z.string().min(1).max(64),
    size: z.number().int().positive(),
    mimeType: z.string().min(1).max(200),
}
