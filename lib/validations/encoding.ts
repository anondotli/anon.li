import { z } from "zod"

/** AES-GCM IV: 12 random bytes, base64url-encoded without padding (16 characters). */
const AES_GCM_IV_PATTERN = /^[A-Za-z0-9_-]{16}$/

export const aesGcmIvSchema = z.string().regex(AES_GCM_IV_PATTERN, "IV must be 16 base64url characters")
