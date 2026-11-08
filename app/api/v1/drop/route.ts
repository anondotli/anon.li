/**
 * GET  /api/v1/drop — list standalone drops
 * POST /api/v1/drop — create a drop (guests too; the browser encrypts first)
 *
 * Authentication: API key or session; POST also accepts guests.
 */

import { enforceRateLimit } from "@/lib/api/rate-limit"
import { paginationQuerySchema, parseJsonBody, parseSearchParams } from "@/lib/api/request"
import { apiCreated, apiList } from "@/lib/api/response"
import { scopeFromContext, withPolicy } from "@/lib/api/route-policy"
import { createDropSchema, serializeDropListItem } from "@/lib/api/v1/drop"
import { isOrgScope } from "@/lib/auth/ownership"
import { requireTurnstile } from "@/lib/auth/turnstile"
import { effectiveStorageLimit, getDropLimits } from "@/lib/billing/limits"
import { getOrgLimitContext } from "@/lib/data/auth"
import { getUserById } from "@/lib/data/user"
import { ValidationError } from "@/lib/errors"
import { getClientIp } from "@/lib/infra/rate-limit"
import { createOwnedDrop } from "@/lib/services/drop/create"
import { DropService } from "@/lib/services/drop/service"
import { issueUploadToken } from "@/lib/services/drop/upload-token"

export const GET = withPolicy(
    {
        auth: "api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        rateLimit: "dropList",
    },
    async (ctx) => {
        const { limit, offset } = parseSearchParams(ctx.request, paginationQuerySchema)
        const scope = scopeFromContext(ctx)
        const [result, user, orgLimitContext] = await Promise.all([
            DropService.listDrops(scope, { limit, offset }),
            getUserById(scope.userId),
            isOrgScope(scope) ? getOrgLimitContext(scope.organizationId) : null,
        ])

        const limits = getDropLimits(orgLimitContext ?? user)
        const storageUsed = orgLimitContext?.storageUsed ?? user?.storageUsed ?? BigInt(0)
        // Org storage is plan-only; a personal admin grant raises the user's floor.
        const storageLimit = BigInt(
            orgLimitContext ? limits.maxStorage : effectiveStorageLimit(limits.maxStorage, user?.storageLimit),
        )

        return apiList(
            result.drops.map(serializeDropListItem),
            ctx.requestId,
            { total: result.total, limit, offset },
            { storage: { used: storageUsed.toString(), limit: storageLimit.toString() } },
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
        const { ownerKey, turnstileToken, ...dropInput } = await parseJsonBody(ctx.request, createDropSchema)

        if (!ctx.userId) {
            // Guests cannot persist vault-wrapped owner keys.
            if (ownerKey) {
                throw ValidationError.field("owner_key", "Owner keys are only available for authenticated drops")
            }
            await requireTurnstile(turnstileToken)
            // Per-IP daily ceiling for anonymous drops, on top of the hourly
            // dropCreate burst limit. It fails closed: an outage must not
            // remove the only daily bound on guest storage writes.
            const guestLimited = await enforceRateLimit(ctx, "dropCreateGuest", await getClientIp())
            if (guestLimited) return guestLimited
        }

        const result = ctx.userId
            ? await createOwnedDrop(scopeFromContext(ctx), dropInput, ownerKey)
            : await DropService.createDrop(null, dropInput)

        // Guests receive an upload capability bound to this drop. The raw token
        // is shown once; only its SHA-256 is stored server-side.
        const uploadToken = ctx.userId ? null : await issueUploadToken(result.dropId)

        return apiCreated(
            {
                drop_id: result.dropId,
                expires_at: result.expiresAt?.toISOString() ?? null,
                owner_key_stored: Boolean(ownerKey && ctx.userId),
                upload_token: uploadToken,
            },
            ctx.requestId,
        )
    },
)
