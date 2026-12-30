/**
 * GET  /api/v1/vault/drop-keys[?drop_id=] — vault-wrapped Drop owner keys
 * POST /api/v1/vault/drop-keys            — store one
 *
 * Authentication: API key only (Bearer ak_...)
 */

import { z } from "zod"

import { parseJsonBody, parseSearchParams } from "@/lib/api/request"
import { apiCreated, apiSuccess } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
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
        org_key_generation: vaultGenerationSchema.optional(),
    })
    .strict()

const dropKeyQuerySchema = z.object({ drop_id: vaultResourceIdSchema.optional() })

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
        const { drop_id } = parseSearchParams(ctx.request, dropKeyQuerySchema)
        if (!drop_id) {
            const keys = await listScopedDropKeys(scope)
            return apiSuccess(keys.map(toApiDropKey), ctx.requestId)
        }
        return apiSuccess(toApiDropKey(await getScopedDropKey(scope, drop_id)), ctx.requestId)
    },
)

export const POST = withPolicy(
    { auth: "api_key", organizationAccess: "subscribed", requireCsrf: true, rateLimit: "vaultOps" },
    async (ctx) => {
        const body = await parseJsonBody(ctx.request, storeDropKeySchema)
        const stored = await storeScopedDropKey(scopeFromContext(ctx), body.drop_id, {
            wrappedKey: body.wrapped_key,
            vaultId: body.vault_id,
            vaultGeneration: body.vault_generation,
            orgKeyGeneration: body.org_key_generation,
        })
        return apiCreated(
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
        )
    },
)
