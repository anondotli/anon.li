import "server-only"

import { z } from "zod"

import { booleanQueryParam, paginationQuerySchema } from "@/lib/api/request"
import { camelKeys, snakeKeys, toSnakeCase } from "@/lib/api/wire"
import { MAX_FORM_SUBMISSION_FILES } from "@/lib/form/schema"
import type { FormListItem, PublicFormView, SubmissionListItem } from "@/lib/services/form/service"
import { aesGcmIvSchema } from "@/lib/validations/encoding"
import {
    attachmentManifestItemFields,
    createFormFields,
    customKeyProofSchema,
    formCustomKeyProblems,
    MAX_ATTACHMENT_MANIFEST_ENTRIES,
    submitFormFields,
    updateFormFields,
} from "@/lib/validations/form"
import { addProblems } from "@/lib/validations/problems"
import { vaultGenerationSchema, vaultIdSchema, wrappedFormKeySchema } from "@/lib/vault/validation"

/**
 * The v1 Form contract: snake_case request schemas (built from the field
 * validators the server actions use, parsed into the camelCase input the Form
 * service takes) and the objects the routes return. A form's `schema` is an
 * opaque, versioned document (lib/form/schema.ts) passed through as-is.
 */

// ─── Requests ────────────────────────────────────────────────────────────────

export const listFormsQuerySchema = paginationQuerySchema.extend({ include_deleted: booleanQueryParam })

/** `include=payload` adds each row's ciphertext, so a page decrypts in one request. */
export const listSubmissionsQuerySchema = paginationQuerySchema.extend({
    unread_only: booleanQueryParam,
    include: z.enum(["payload"]).optional(),
})

/**
 * POST /form. The private key is wrapped to the caller's vault (vault_id and
 * vault_generation), or for a team form to the team key at org_key_generation.
 */
export const createFormSchema = z
    .object({
        ...snakeKeys(createFormFields),
        wrapped_private_key: createFormFields.wrappedPrivateKey.and(wrappedFormKeySchema),
        vault_generation: vaultGenerationSchema,
        vault_id: vaultIdSchema.optional(),
        org_key_generation: z.number().int().positive().optional(),
    })
    .strict()
    .transform(camelKeys)
    .superRefine((form, ctx) => addProblems(ctx, formCustomKeyProblems(form), toSnakeCase))

/** PATCH /form/:id (?action=update). Every field is optional. */
export const updateFormSchema = z
    .object(snakeKeys(updateFormFields))
    .strict()
    .transform(camelKeys)
    .superRefine((form, ctx) => addProblems(ctx, formCustomKeyProblems(form), toSnakeCase))

/** PATCH /form/:id?action=toggle: set `disabled` (safe to retry), or omit it to flip the state. */
export const toggleFormSchema = z.object({ disabled: z.boolean().optional() }).strict().optional()

/** POST /form/:id/submit. */
export const submitFormSchema = z
    .object({
        ...snakeKeys(submitFormFields),
        attachment_manifest: z
            .array(z.object(snakeKeys(attachmentManifestItemFields)).strict().transform(camelKeys))
            .max(MAX_ATTACHMENT_MANIFEST_ENTRIES)
            .optional(),
    })
    .strict()
    .transform(camelKeys)

/** POST /form/:id/unlock: proof derived from the form password; the password never leaves the browser. */
export const unlockFormSchema = z.object({ custom_key_proof: customKeyProofSchema }).strict()

/** POST /form/:id/upload-token: the attachments a submission is about to upload. */
export const uploadTokenSchema = z
    .object({
        iv: aesGcmIvSchema,
        files: z
            .array(
                z
                    .object({
                        field_id: z.string().min(1).max(64),
                        size: z.number().int().positive(),
                        mime_type: z.string().min(1).max(200),
                    })
                    .strict()
                    .transform(camelKeys),
            )
            .min(1)
            .max(MAX_FORM_SUBMISSION_FILES),
        expiry: z.number().int().min(1).max(30).optional(),
        turnstile_token: z.string().min(1).max(2048).optional(),
        custom_key_proof: customKeyProofSchema.optional(),
    })
    .strict()
    .transform(camelKeys)

// ─── Responses ───────────────────────────────────────────────────────────────

export function serializeFormListItem(form: FormListItem) {
    return {
        id: form.id,
        title: form.title,
        description: form.description,
        active: form.active,
        disabled_by_user: form.disabledByUser,
        taken_down: form.takenDown,
        allow_file_uploads: form.allowFileUploads,
        submissions_count: form.submissionsCount,
        max_submissions: form.maxSubmissions,
        closes_at: form.closesAt?.toISOString() ?? null,
        hide_branding: form.hideBranding,
        notify_on_submission: form.notifyOnSubmission,
        created_at: form.createdAt.toISOString(),
        updated_at: form.updatedAt.toISOString(),
    }
}

/** What a respondent's browser needs to render and encrypt a submission. */
export function serializePublicForm(form: PublicFormView) {
    return {
        id: form.id,
        title: form.title,
        description: form.description,
        schema: form.schema,
        field_count: form.fieldCount,
        public_key: form.publicKey,
        custom_key: form.customKey,
        salt: form.salt,
        custom_key_data: form.customKeyData,
        custom_key_iv: form.customKeyIv,
        active: form.active,
        hide_branding: form.hideBranding,
        closes_at: form.closesAt?.toISOString() ?? null,
        allow_file_uploads: form.allowFileUploads,
        max_file_size_override: form.maxFileSizeOverride,
    }
}

export function serializeSubmissionListItem(submission: SubmissionListItem) {
    return {
        id: submission.id,
        created_at: submission.createdAt.toISOString(),
        read_at: submission.readAt?.toISOString() ?? null,
        has_attached_drop: submission.hasAttachedDrop,
        attached_drop_id: submission.attachedDropId,
        ...(submission.payload && {
            ephemeral_pub_key: submission.payload.ephemeralPubKey,
            iv: submission.payload.iv,
            encrypted_payload: submission.payload.encryptedPayload,
        }),
    }
}
