import { z } from "zod"

import { apiSuccess, withNoStore } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { ValidationError } from "@/lib/errors"
import { getScopedDropKey, listScopedDropKeys, storeScopedDropKey } from "@/lib/services/vault/owner-keys"
import {
    vaultGenerationSchema,
    vaultIdSchema,
    vaultResourceIdSchema,
    wrappedDropKeySchema,
} from "@/lib/vault/validation"

export const dynamic = "force-dynamic"

const storeDropKeySchema = z
    .object({
        drop_id: vaultResourceIdSchema,
        wrapped_key: wrappedDropKeySchema,
        vault_id: vaultIdSchema,
        vault_generation: vaultGenerationSchema,
    })
    .strict()

type ScopedDropKey = Awaited<ReturnType<typeof listScopedDropKeys>>[number]

function toApiDropKey(key: ScopedDropKey) {
    return {
        drop_id: key.dropId,
        wrapped_key: key.wrappedKey,
        vault_generation: key.vaultGeneration,
        ...(key.organizationId
            ? { organization_id: key.organizationId, org_key_generation: key.orgKeyGeneration }
            : {}),
    }
}

export const GET = withPolicy(
    { auth: "api_key", organizationAccess: "subscribed", rateLimit: "vaultDropKeysRead" },
    async (ctx) => {
        const scope = scopeFromContext(ctx)
        const url = new URL(ctx.request.url)
        const dropId = url.searchParams.get("drop_id") || url.searchParams.get("dropId")
        if (!dropId) {
            const keys = await listScopedDropKeys(scope)
            return withNoStore(apiSuccess(keys.map(toApiDropKey), ctx.requestId))
        }
        if (!vaultResourceIdSchema.safeParse(dropId).success) throw new ValidationError("Invalid drop id")
        const key = await getScopedDropKey(scope, dropId)
        return withNoStore(apiSuccess(toApiDropKey(key), ctx.requestId))
    },
)

export const POST = withPolicy(
    { auth: "api_key", organizationAccess: "subscribed", requireCsrf: true, rateLimit: "vaultOps" },
    async (ctx) => {
        const body = storeDropKeySchema.safeParse(await ctx.request.json().catch(() => null))
        if (!body.success) throw new ValidationError("Invalid request body")
        const scope = scopeFromContext(ctx)
        const stored = await storeScopedDropKey(scope, scope.userId, {
            resourceId: body.data.drop_id,
            wrappedKey: body.data.wrapped_key,
            vaultId: body.data.vault_id,
            vaultGeneration: body.data.vault_generation,
        })
        return withNoStore(
            apiSuccess(
                {
                    drop_id: stored.dropId,
                    vault_generation: stored.vaultGeneration,
                    ...(stored.orgBinding
                        ? {
                              organization_id: stored.orgBinding.organizationId,
                              org_key_generation: stored.orgBinding.orgKeyGeneration,
                          }
                        : {}),
                },
                ctx.requestId,
            ),
        )
    },
)
