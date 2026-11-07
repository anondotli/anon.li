import { z } from "zod"

import { setupVault } from "@/lib/services/vault/account"
import { vaultRoute } from "@/lib/vault/route"
import { authSaltSchema, authSecretSchema, vaultSaltSchema, wrappedVaultKeySchema } from "@/lib/vault/validation"

const setupSchema = z.object({
    // This verifies an existing credential and may predate the current 12-char
    // policy. Enforce the stronger policy on the new vault password, not here.
    currentPassword: z.string().min(1).optional(),
    authSecret: authSecretSchema,
    authSalt: authSaltSchema,
    vaultSalt: vaultSaltSchema,
    passwordWrappedVaultKey: wrappedVaultKeySchema,
})

export const POST = vaultRoute(
    {
        name: "setup",
        freshSessionMessage: "Please sign in again to finish setting up your vault",
        csrf: true,
        rateLimitKey: "vaultSetup",
        body: setupSchema,
    },
    ({ session, body }) => setupVault(session.user.id, body),
)
