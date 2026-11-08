/**
 * GET  /api/v1/api-key — list API keys
 * POST /api/v1/api-key — create an API key (the raw key is returned once)
 *
 * Authentication: browser session with 2FA verified. An API key can't
 * manage API keys.
 */

import { z } from "zod"

import { parseJsonBody } from "@/lib/api/request"
import { apiCreated, apiFullList } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { DAY_MS } from "@/lib/constants"
import { getApiKeys } from "@/lib/data/api-key"
import { ApiKeyService } from "@/lib/services/api-key"

export const dynamic = "force-dynamic"

const createApiKeySchema = z
    .object({
        label: z.string().trim().min(1).max(100).optional(),
        expires_in_days: z.number().int().min(1).max(365).optional(),
    })
    .strict()

export const GET = withPolicy(
    {
        auth: "session",
        rateLimit: "apiKey",
    },
    async (ctx) => {
        const apiKeys = await getApiKeys(scopeFromContext(ctx))
        return apiFullList(
            apiKeys.map((key) => ({
                id: key.id,
                key_prefix: key.keyPrefix,
                label: key.label,
                created_at: key.createdAt.toISOString(),
                last_used_at: key.lastUsedAt?.toISOString() ?? null,
                expires_at: key.expiresAt?.toISOString() ?? null,
            })),
            ctx.requestId,
        )
    },
)

export const POST = withPolicy(
    {
        auth: "session",
        organizationAccess: "subscribed",
        requireCsrf: true,
        rateLimit: "apiKey",
    },
    async (ctx) => {
        const { label, expires_in_days } = await parseJsonBody(ctx.request, createApiKeySchema)
        const expiresAt = expires_in_days ? new Date(Date.now() + expires_in_days * DAY_MS) : undefined

        const apiKey = await ApiKeyService.createWithMetadata(scopeFromContext(ctx), label || "My API Key", expiresAt)

        return apiCreated(
            {
                id: apiKey.id,
                key: apiKey.key,
                key_prefix: apiKey.keyPrefix,
                label: apiKey.label,
                created_at: apiKey.createdAt.toISOString(),
                expires_at: apiKey.expiresAt?.toISOString() ?? null,
            },
            ctx.requestId,
        )
    },
)
