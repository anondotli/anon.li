import "server-only"

import { z } from "zod"

import { encryptedAliasMetadataSchema } from "@/lib/validations/alias"

/**
 * The v1 alias contract: request schemas and the alias object. The object is
 * addy.io-shaped (so addy-compatible clients read it as-is); `description`,
 * `label` and `note` are always null because alias metadata is vault-encrypted.
 */

interface AliasRow {
    id: string
    email: string
    active: boolean
    encryptedLabel?: string | null
    encryptedNote?: string | null
    createdAt: Date
    updatedAt: Date
}

export function serializeAlias(alias: AliasRow) {
    return {
        id: alias.id,
        email: alias.email,
        active: alias.active,
        description: null,
        label: null,
        note: null,
        encrypted_label: alias.encryptedLabel || null,
        encrypted_note: alias.encryptedNote || null,
        metadata_version: 1,
        created_at: alias.createdAt.toISOString(),
        updated_at: alias.updatedAt.toISOString(),
    }
}

/** Metadata fields a create request may not carry: labels and notes are set later, encrypted. */
function rejectedOnCreate() {
    const error =
        "Alias labels and notes are vault-encrypted. Create the alias first, then PATCH encrypted_label or encrypted_note using the returned alias ID."
    const field = z.never({ error }).optional()
    return { description: field, label: field, note: field, encrypted_label: field, encrypted_note: field }
}

const recipientFields = {
    recipient_ids: z.array(z.string().max(50)).max(10).optional(),
    recipient_email: z.email().max(254).optional(),
}

const formatToInternal = {
    random_characters: "RANDOM",
    random_words: "RANDOM",
    uuid: "RANDOM",
    custom: "CUSTOM",
} as const

/** POST /alias. `format` is addy-compatible; every random format maps to the same generator. */
export const createAliasSchema = z
    .object({
        domain: z.string().max(253).default("anon.li"),
        format: z.enum(["random_characters", "random_words", "uuid", "custom"]).default("random_characters"),
        local_part: z.string().max(64).optional(),
        ...recipientFields,
        ...rejectedOnCreate(),
    })
    .strict()
    .transform(({ domain, format, local_part, recipient_ids, recipient_email }) => {
        const internalFormat = formatToInternal[format]
        return {
            domain,
            format: internalFormat,
            localPart: internalFormat === "CUSTOM" ? local_part : undefined,
            recipientIds: recipient_ids,
            recipientEmail: recipient_email,
        }
    })

/** POST /alias?generate=true: a random alias, optionally with an empty body. */
export const generateAliasSchema = z
    .object({
        domain: z.string().max(253).default("anon.li"),
        ...recipientFields,
        ...rejectedOnCreate(),
    })
    .strict()
    .optional()
    .transform((body) => ({
        domain: body?.domain ?? "anon.li",
        format: "RANDOM" as const,
        recipientIds: body?.recipient_ids,
        recipientEmail: body?.recipient_email,
    }))

const plaintextMetadata = z
    .never({
        error: "Plaintext alias labels and notes are no longer accepted. Use encrypted_label and encrypted_note.",
    })
    .optional()

/** PATCH /alias/:id. Every field is optional; an empty object changes nothing. */
export const updateAliasSchema = z
    .object({
        active: z.boolean().optional(),
        description: plaintextMetadata,
        label: plaintextMetadata,
        note: plaintextMetadata,
        encrypted_label: encryptedAliasMetadataSchema.nullable().optional(),
        encrypted_note: encryptedAliasMetadataSchema.nullable().optional(),
        recipient_id: z.string().max(50).optional(),
        ...recipientFields,
        // Required with encrypted_label/encrypted_note on team (org) aliases: the
        // org vault key generation the ciphertext was made with.
        org_key_generation: z.number().int().positive().optional(),
    })
    .strict()
    .transform((body) => ({
        ...(body.active !== undefined && { active: body.active }),
        ...(body.encrypted_label !== undefined && { encryptedLabel: body.encrypted_label, clearLegacyLabel: true }),
        ...(body.encrypted_note !== undefined && { encryptedNote: body.encrypted_note, clearLegacyNote: true }),
        // recipient_ids replaces the whole list; recipient_id is the single-recipient shorthand.
        ...(body.recipient_ids !== undefined
            ? { recipientIds: body.recipient_ids }
            : body.recipient_id !== undefined && { recipientId: body.recipient_id }),
        ...(body.recipient_email !== undefined && { recipientEmail: body.recipient_email }),
        ...(body.org_key_generation !== undefined && { orgKeyGeneration: body.org_key_generation }),
    }))
