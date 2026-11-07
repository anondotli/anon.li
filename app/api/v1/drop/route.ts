/**
 * GET /api/v1/drop - List drops for authenticated user
 * POST /api/v1/drop - Create a new drop (file collection)
 *
 * CLI-friendly API with client-side E2EE
 */

import { z } from "zod"

import { apiError, apiList, apiSuccess, ErrorCodes, withNoStore, zodErrorToDetails } from "@/lib/api-response"
import { checkVaultIdentity, vaultIdentityErrorResponse } from "@/lib/vault/identity"
import { effectiveStorageLimit, getDropLimits } from "@/lib/limits"
import { isOrgScope, ownerWhere, type OwnerScope } from "@/lib/ownership"
import { prisma } from "@/lib/prisma"
import { getOrgLimitContext } from "@/lib/data/auth"
import { getUserById } from "@/lib/data/user"
import { getClientIp, checkRateLimit, rateLimiters } from "@/lib/rate-limit"
import { withPolicy, scopeFromContext } from "@/lib/route-policy"
import { DropService, type DropListItem } from "@/lib/services/drop"
import { issueUploadToken } from "@/lib/services/drop-upload-token"
import { getTurnstileError } from "@/lib/turnstile"
import {
    DropOwnerKeyConflictError,
    persistOwnedDropKey,
} from "@/lib/vault/drop-owner-keys"
import {
    vaultGenerationSchema,
    vaultIdSchema,
    wrappedDropKeySchema,
} from "@/lib/vault/validation"

const ownerKeySchema = z.object({
    wrappedKey: wrappedDropKeySchema,
    vaultId: vaultIdSchema,
    vaultGeneration: vaultGenerationSchema,
})

const createDropSchema = z.object({
    iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/, "IV must be 16 base64url characters"),
    encryptedTitle: z.string().max(1024).optional(),
    encryptedMessage: z.string().max(4096).optional(),
    expiry: z.number().int().min(1).max(30).optional(),
    maxDownloads: z.number().int().min(1).max(1_000_000).optional(),
    customKey: z.boolean().optional(),
    salt: z.string().length(43).optional(),
    customKeyData: z.string().min(70).max(512).optional(),
    customKeyIv: z.string().length(16).optional(),
    hideBranding: z.boolean().optional(),
    notifyOnDownload: z.boolean().optional(),
    fileCount: z.number().int().min(1).max(50).optional(),
    turnstileToken: z.string().min(1).max(2048).optional(),
    ownerKey: ownerKeySchema.optional(),
}).refine((data) => {
    if (data.customKey) {
        return !!data.salt && !!data.customKeyData && !!data.customKeyIv
    }
    return true
}, {
    message: "Custom key drops must include salt, encrypted key, and IV",
    path: ["customKey"],
})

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

        return apiList(data, ctx.requestId, { total: result.total, limit, offset }, {
            storage: {
                used: storageUsed.toString(),
                limit: storageLimit.toString(),
            },
        })
    }
)

export const POST = withPolicy(
    {
        auth: "optional_api_key_or_session",
        organizationAccess: "subscribed",
        apiQuota: "drop",
        requireCsrf: true,
        checkBan: "upload",
        rateLimit: "dropCreate",
        rateLimitIdentifier: async (ctx) => ctx.userId ?? await getClientIp(),
    },
    async (ctx) => {
        const body = await ctx.request.json().catch(() => null)
        const validation = createDropSchema.safeParse(body)

        if (!validation.success) {
            return apiError(
                "Validation failed",
                ErrorCodes.VALIDATION_ERROR,
                ctx.requestId,
                400,
                zodErrorToDetails(validation.error)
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
            const guestLimited = await checkRateLimit(
                rateLimiters.dropCreateGuest,
                await getClientIp(),
                true,
            )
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

        let orgBinding: { organizationId: string; orgKeyGeneration: number } | undefined
        if (ownerKey && scope) {
            if (isOrgScope(scope)) {
                const organization = await prisma.organization.findUnique({
                    where: { id: scope.organizationId },
                    select: { orgKeyGeneration: true },
                })
                if (!organization || organization.orgKeyGeneration < 1) {
                    return apiError("Team encryption key is not set up yet", ErrorCodes.CONFLICT, ctx.requestId, 409)
                }
                orgBinding = {
                    organizationId: scope.organizationId,
                    orgKeyGeneration: organization.orgKeyGeneration,
                }
            } else {
                const security = await prisma.userSecurity.findUnique({
                    where: { userId: scope.userId },
                    select: { id: true, vaultGeneration: true },
                })
                const identityError = vaultIdentityErrorResponse(
                    checkVaultIdentity(security, {
                        vaultId: ownerKey.vaultId,
                        vaultGeneration: ownerKey.vaultGeneration,
                    }),
                    ctx.requestId
                )
                if (identityError) return identityError
            }
        }

        const result = await DropService.createDrop(scope, dropInput)

        if (ownerKey && ctx.userId) {
            try {
                await persistOwnedDropKey(
                    prisma,
                    ctx.userId,
                    result.dropId,
                    ownerKey.wrappedKey,
                    ownerKey.vaultGeneration,
                    orgBinding,
                )
            } catch (error) {
                await prisma.drop.deleteMany({
                    where: {
                        id: result.dropId,
                        ...(scope ? ownerWhere(scope) : { userId: ctx.userId }),
                        uploadComplete: false,
                    },
                })

                if (error instanceof DropOwnerKeyConflictError) {
                    return apiError("Drop key not found", ErrorCodes.NOT_FOUND, ctx.requestId, 404)
                }

                return apiError("Failed to store drop encryption key", ErrorCodes.INTERNAL_ERROR, ctx.requestId, 500)
            }
        }

        // Guests receive an upload capability bound to this drop. The raw token
        // is shown once; only its SHA-256 is stored server-side.
        const uploadToken = ctx.userId ? null : await issueUploadToken(result.dropId)

        return withNoStore(apiSuccess({
            drop_id: result.dropId,
            expires_at: result.expiresAt?.toISOString() || null,
            owner_key_stored: Boolean(ownerKey && ctx.userId),
            upload_token: uploadToken,
        }, ctx.requestId))
    }
)
