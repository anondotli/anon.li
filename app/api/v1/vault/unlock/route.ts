/**
 * POST /api/v1/vault/unlock — prove the vault password, get the wrapped vault key
 *
 * Authentication: personal API key only (Bearer ak_...)
 */

import { z } from "zod"

import { parseJsonBody } from "@/lib/api/request"
import { apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { isOrgScope } from "@/lib/auth/ownership"
import { ForbiddenError } from "@/lib/errors"
import { unlockWithAuthSecret } from "@/lib/services/vault/account"
import { authSecretSchema } from "@/lib/vault/validation"

export const dynamic = "force-dynamic"

const unlockSchema = z.object({ auth_secret: authSecretSchema }).strict()

export const POST = withPolicy({ auth: "api_key", requireCsrf: true, rateLimit: "vaultOps" }, async (ctx) => {
    const scope = scopeFromContext(ctx)
    if (isOrgScope(scope)) throw new ForbiddenError("A personal API key is required")

    const { auth_secret } = await parseJsonBody(ctx.request, unlockSchema)
    const vault = await unlockWithAuthSecret(scope.userId, auth_secret)

    return apiSuccess(
        {
            vault_id: vault.vaultId,
            vault_generation: vault.vaultGeneration,
            vault_salt: vault.vaultSalt,
            password_wrapped_vault_key: vault.passwordWrappedVaultKey,
            kdf_version: vault.kdfVersion,
        },
        ctx.requestId,
    )
})
