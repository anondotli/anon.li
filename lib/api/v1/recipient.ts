import "server-only"

import type { Recipient } from "@prisma/client"
import { z } from "zod"

/** The v1 recipient contract: request schemas and the recipient object. */

export const createRecipientSchema = z.object({ email: z.email("Invalid email address") }).strict()

export const updateRecipientSchema = z
    .object({
        is_default: z.boolean().optional(),
        pgp_encrypt_subject: z.boolean().optional(),
    })
    .strict()

export const setPgpKeySchema = z
    .object({
        public_key: z.string().min(1, "Public key is required"),
        name: z.string().max(100).optional(),
    })
    .strict()

type RecipientRow = Pick<
    Recipient,
    "id" | "email" | "verified" | "isDefault" | "pgpFingerprint" | "pgpKeyName" | "pgpEncryptSubject" | "createdAt"
> & { _count: { aliases: number } }

export function serializeRecipient(recipient: RecipientRow) {
    return {
        id: recipient.id,
        email: recipient.email,
        verified: recipient.verified,
        is_default: recipient.isDefault,
        pgp_fingerprint: recipient.pgpFingerprint,
        pgp_key_name: recipient.pgpKeyName,
        pgp_encrypt_subject: recipient.pgpEncryptSubject,
        alias_count: recipient._count.aliases,
        created_at: recipient.createdAt.toISOString(),
    }
}
