import { z } from "zod"

import { apiSuccess, withNoStore } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { isOrgScope } from "@/lib/auth/ownership"
import { ForbiddenError } from "@/lib/errors"
import { unlockWithAuthSecret } from "@/lib/services/vault/account"
import { authSecretSchema } from "@/lib/vault/validation"

export const dynamic = "force-dynamic"

const unlockSchema = z.object({ auth_secret: authSecretSchema }).strict()

/** Vault unlock for personal API keys: proves the vault password, returns the wrapped vault key. */
export const POST = withPolicy({ auth: "api_key", requireCsrf: true, rateLimit: "vaultOps" }, async (ctx) => {
    const scope = scopeFromContext(ctx)
    if (isOrgScope(scope)) throw new ForbiddenError("A personal API key is required")

    const { auth_secret } = unlockSchema.parse(await ctx.request.json().catch(() => null))
    const vault = await unlockWithAuthSecret(scope.userId, auth_secret)

    return withNoStore(
        apiSuccess(
            {
                vault_id: vault.vaultId,
                vault_generation: vault.vaultGeneration,
                vault_salt: vault.vaultSalt,
                password_wrapped_vault_key: vault.passwordWrappedVaultKey,
                kdf_version: vault.kdfVersion,
            },
            ctx.requestId,
        ),
    )
})
