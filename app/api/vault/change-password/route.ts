import { z } from "zod"

import { changeVaultPassword } from "@/lib/services/vault/account"
import { vaultRoute } from "@/lib/vault/route"
import { authSaltSchema, authSecretSchema, vaultSaltSchema, wrappedVaultKeySchema } from "@/lib/vault/validation"

const changePasswordSchema = z.object({
    currentAuthSecret: authSecretSchema,
    newAuthSecret: authSecretSchema,
    newAuthSalt: authSaltSchema,
    newVaultSalt: vaultSaltSchema,
    newPasswordWrappedVaultKey: wrappedVaultKeySchema,
    revokeOtherSessions: z.boolean().default(true),
})

export const POST = vaultRoute(
    {
        name: "change-password",
        freshSessionMessage: "Please sign in again to change your password",
        csrf: true,
        body: changePasswordSchema,
    },
    ({ session, body }) => changeVaultPassword(session.user.id, session.session.id, body),
)
