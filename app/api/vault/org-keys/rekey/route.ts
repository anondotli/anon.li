import { z } from "zod"

import { ErrorCodes } from "@/lib/api/response"
import { ApiError, ValidationError } from "@/lib/errors"
import { listRotationMaterial, rotateOrgKey } from "@/lib/services/vault/org-rotation"
import { encryptedAliasMetadataSchema } from "@/lib/validations/alias"
import { CIPHERTEXT_HASH_PATTERN } from "@/lib/vault/ciphertext-hash"
import { organizationIdParam, vaultRoute } from "@/lib/vault/route"
import { vaultResourceIdSchema } from "@/lib/vault/validation"

/**
 * Team key rotation. GET ?organizationId= lists everything wrapped to the
 * current team key; POST stores it re-wrapped to the new key, together with
 * fresh grants for every member, in one transaction. Owner/admin only.
 */

const MAX_REKEY_BODY_BYTES = 16 * 1024 * 1024

const rekeyItem = z.object({ id: vaultResourceIdSchema, wrappedKey: z.string().min(1).max(4096) })
const memberGrant = z.object({ userId: vaultResourceIdSchema, wrappedOrgVaultKey: z.string().min(1).max(4096) })
const ciphertextHash = z.string().regex(CIPHERTEXT_HASH_PATTERN)
const aliasMetadataUpdate = z
    .object({
        id: vaultResourceIdSchema,
        // SHA-256 of the ciphertext the client saw at GET (null = field was empty).
        previousLabelHash: ciphertextHash.nullable(),
        previousNoteHash: ciphertextHash.nullable(),
        encryptedLabel: encryptedAliasMetadataSchema.optional(),
        encryptedNote: encryptedAliasMetadataSchema.optional(),
    })
    .strict()
    // Only an existing field can be re-encrypted.
    .refine((item) => item.encryptedLabel === undefined || item.previousLabelHash !== null)
    .refine((item) => item.encryptedNote === undefined || item.previousNoteHash !== null)
const rekeySchema = z.object({
    organizationId: vaultResourceIdSchema,
    orgKeyGeneration: z.number().int().positive(),
    // Rotation is all-or-nothing, so an item-count cap could make a large
    // organization impossible to rotate. Total bytes are bounded while reading
    // the body instead, alongside per-field limits, CSRF, and rate limiting.
    memberGrants: z.array(memberGrant),
    dropKeys: z.array(rekeyItem),
    formKeys: z.array(rekeyItem),
    // Optional for clients that predate team alias metadata.
    aliasMetadata: z
        .array(aliasMetadataUpdate)
        .default([])
        .refine((items) => new Set(items.map((a) => a.id)).size === items.length),
})

const bodyTooLarge = () =>
    new ApiError("Rotation payload exceeds the 16 MiB atomic request limit", 413, ErrorCodes.VALIDATION_ERROR)

/** Read the JSON body, refusing more than MAX_REKEY_BODY_BYTES without buffering it all first. */
async function readRotationBody(request: Request): Promise<unknown> {
    const contentLength = Number(request.headers.get("content-length"))
    if (Number.isFinite(contentLength) && contentLength > MAX_REKEY_BODY_BYTES) throw bodyTooLarge()
    if (!request.body) return null

    const reader = request.body.getReader()
    const decoder = new TextDecoder()
    let bytesRead = 0
    let text = ""
    while (true) {
        const { done, value } = await reader.read()
        if (done) break
        bytesRead += value.byteLength
        if (bytesRead > MAX_REKEY_BODY_BYTES) {
            await reader.cancel().catch(() => undefined)
            throw bodyTooLarge()
        }
        text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()

    try {
        return JSON.parse(text) as unknown
    } catch {
        return null
    }
}

export const GET = vaultRoute({ name: "vault-org-keys-rekey" }, ({ request, session }) =>
    listRotationMaterial(session.user, organizationIdParam(request)),
)

export const POST = vaultRoute({ name: "vault-org-keys-rekey", csrf: true }, async ({ request, session }) => {
    const rotation = rekeySchema.safeParse(await readRotationBody(request))
    if (!rotation.success) throw new ValidationError("Invalid request body")
    return rotateOrgKey(session.user, rotation.data)
})
