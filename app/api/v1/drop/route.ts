/**
 * GET /api/v1/drop - List drops for authenticated user
 * POST /api/v1/drop - Create a new drop (file collection)
 *
 * CLI-friendly API with client-side E2EE
 */

import { apiError, apiList, apiSuccess, ErrorCodes, withNoStore, zodErrorToDetails } from "@/lib/api/response"
import { withPolicy, scopeFromContext } from "@/lib/api/route-policy"
import { isOrgScope, type OwnerScope } from "@/lib/auth/ownership"
import { getTurnstileError } from "@/lib/auth/turnstile"
import { effectiveStorageLimit, getDropLimits } from "@/lib/billing/limits"
import { getOrgLimitContext } from "@/lib/data/auth"
import { getUserById } from "@/lib/data/user"
import { getClientIp, checkRateLimit, rateLimiters } from "@/lib/infra/rate-limit"
import { createOwnedDrop } from "@/lib/services/drop/create"
import { DropService, type DropListItem } from "@/lib/services/drop/service"
import { issueUploadToken } from "@/lib/services/drop/upload-token"
import { createDropApiSchema } from "@/lib/validations/drop"

export const GET = withPolicy(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        rateLimit: "dropList",
    },
    async (ctx) => {
        if (!ctx.userId) {
            return apiError("Unauthorized", ErrorCodes.UNAUTHORIZED, ctx.requestId, 401)
        }

        const url = new URL(ctx.request.url)
        const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "50", 10) || 50, 1), 100)
        const offset = Math.max(parseInt(url.searchParams.get("offset") || "0", 10) || 0, 0)

        const scope = scopeFromContext(ctx)
        const [result, user, orgLimitContext] = await Promise.all([
            DropService.listDrops(scope, { limit, offset }),
            getUserById(ctx.userId),
            isOrgScope(scope) ? getOrgLimitContext(scope.organizationId) : null,
        ])

        const limits = getDropLimits(orgLimitContext ?? user)
        const storageUsed = orgLimitContext?.storageUsed ?? user?.storageUsed ?? BigInt(0)
        // Org storage is plan-only; a personal admin grant raises the user's floor.
        const storageLimit = BigInt(
            orgLimitContext ? limits.maxStorage : effectiveStorageLimit(limits.maxStorage, user?.storageLimit),
        )

        const data = result.drops.map((drop: DropListItem) => ({
            ...drop,
            expires_at: drop.expiresAt?.toISOString() || null,
            created_at: drop.createdAt.toISOString(),
        }))

        return apiList(
            data,
            ctx.requestId,
            { total: result.total, limit, offset },
            {
                storage: {
                    used: storageUsed.toString(),
                    limit: storageLimit.toString(),
                },
            },
        )
    },
)

export const POST = withPolicy(
    {
        auth: "optional_api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        checkBan: "upload",
        rateLimit: "dropCreate",
        rateLimitIdentifier: async (ctx) => ctx.userId ?? (await getClientIp()),
    },
    async (ctx) => {
        const body = await ctx.request.json().catch(() => null)
        const validation = createDropApiSchema.safeParse(body)

        if (!validation.success) {
            return apiError(
                "Validation failed",
                ErrorCodes.VALIDATION_ERROR,
                ctx.requestId,
                400,
                zodErrorToDetails(validation.error),
            )
        }

        const { ownerKey, turnstileToken, ...dropInput } = validation.data
        const scope: OwnerScope | null = ctx.userId ? scopeFromContext(ctx) : null

        if (!ctx.userId) {
            const turnstileError = await getTurnstileError(turnstileToken)
            if (turnstileError) {
                return apiError(turnstileError, ErrorCodes.VALIDATION_ERROR, ctx.requestId, 400)
            }
            // Per-IP daily ceiling for anonymous drops, on top of the hourly
            // dropCreate burst limit — bounds anonymous bandwidth cost/abuse.
            // Anonymous storage allocation fails closed when Redis is
            // unavailable; otherwise an outage would remove the only daily
            // bandwidth ceiling and allow unbounded guest R2 writes.
            const guestLimited = await checkRateLimit(rateLimiters.dropCreateGuest, await getClientIp(), true)
            if (guestLimited) return guestLimited
        }

        // Guests cannot persist vault-wrapped owner keys.
        if (!ctx.userId && ownerKey) {
            return apiError(
                "Owner keys are only available for authenticated drops",
                ErrorCodes.VALIDATION_ERROR,
                ctx.requestId,
                400,
            )
        }

        const result = scope
            ? await createOwnedDrop(scope, dropInput, ownerKey)
            : await DropService.createDrop(null, dropInput)

        // Guests receive an upload capability bound to this drop. The raw token
        // is shown once; only its SHA-256 is stored server-side.
        const uploadToken = ctx.userId ? null : await issueUploadToken(result.dropId)

        return withNoStore(
            apiSuccess(
                {
                    drop_id: result.dropId,
                    expires_at: result.expiresAt?.toISOString() || null,
                    owner_key_stored: Boolean(ownerKey && ctx.userId),
                    upload_token: uploadToken,
                },
                ctx.requestId,
            ),
        )
    },
)
