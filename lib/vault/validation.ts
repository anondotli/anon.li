import { z } from "zod"

export const BASE64URL_REGEX = /^[A-Za-z0-9_-]+$/

function base64UrlSchema(options?: { min?: number; max?: number; exactLength?: number; message?: string }) {
    let schema = z.string().regex(BASE64URL_REGEX, options?.message ?? "Must be a base64url-encoded value")

    if (options?.exactLength !== undefined) {
        schema = schema.length(options.exactLength)
    }

    if (options?.min !== undefined) {
        schema = schema.min(options.min)
    }

    if (options?.max !== undefined) {
        schema = schema.max(options.max)
    }

    return schema
}

export const vaultIdSchema = z.cuid()
export const vaultResourceIdSchema = z.string().min(1).max(64)
export const authSecretSchema = base64UrlSchema({ min: 16, max: 2048 })
export const authSaltSchema = base64UrlSchema({ exactLength: 43 })
export const vaultSaltSchema = base64UrlSchema({ exactLength: 43 })
export const wrappedVaultKeySchema = base64UrlSchema({ min: 32, max: 2048 })
export const wrappedDropKeySchema = base64UrlSchema({ min: 16, max: 2048 })
export const wrappedFormKeySchema = base64UrlSchema({ min: 16, max: 2048 })
export const vaultGenerationSchema = z.number().int().positive()
/** The team key a dashboard write was wrapped to. Both are left out for a personal vault. */
export const orgKeyFields = {
    orgKeyGeneration: vaultGenerationSchema.optional(),
    orgKeyOrganizationId: vaultResourceIdSchema.optional(),
}
// Org shared-E2EE identity keypair (docs/architecture/org-e2ee.md). Public key is a
// raw uncompressed P-256 point (65 bytes → ~88 base64url chars); wrapped private key
// is a vault-wrapped PKCS#8 payload (a few hundred bytes).
export const identityPublicKeySchema = base64UrlSchema({ min: 80, max: 256 })
export const wrappedIdentityPrivateKeySchema = base64UrlSchema({ min: 100, max: 2048 })
