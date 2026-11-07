import "server-only"

import type { z } from "zod"

import { requestIdFrom } from "@/lib/api/request-id"
import { apiError, apiSuccess, ErrorCodes, withNoStore } from "@/lib/api/response"
import { ApiError, ValidationError } from "@/lib/errors"
import type { RateLimitKey } from "@/lib/infra/rate-limit"
import { runWithRequestId } from "@/lib/infra/request-context"
import { logVaultError, logVaultWarn } from "@/lib/vault/api"
import { enforceVaultRequestGuards } from "@/lib/vault/http"
import { getVaultSession, type VaultSessionResult } from "@/lib/vault/server"
import { vaultResourceIdSchema } from "@/lib/vault/validation"

interface VaultRouteOptions<TBody> {
    /** Route name in logs. */
    name: string
    /** Require a verified 2FA challenge when the account has 2FA (default true). */
    require2FA?: boolean
    /**
     * Require a recently created session for sensitive changes. A valid but
     * older session is rejected with SESSION_NOT_FRESH and this message, so the
     * client can offer a re-sign-in.
     */
    freshSessionMessage?: string
    csrf?: boolean
    /** Defaults to the shared vaultOps limiter. */
    rateLimitKey?: RateLimitKey
    /** JSON body schema; a body that doesn't match is rejected with 400. */
    body?: z.ZodType<TBody>
}

interface VaultRouteContext<TBody> {
    request: Request
    requestId: string
    session: VaultSessionResult
    body: TBody
}

/**
 * Route handler for /api/vault/*: authenticates the vault session, applies
 * CSRF and rate limits, validates the body, and responds with the standard
 * envelope and `Cache-Control: no-store`. Handlers return response data or
 * throw a typed ApiError; unexpected errors become a logged 500.
 */
export function vaultRoute<TBody = undefined>(
    options: VaultRouteOptions<TBody>,
    handler: (ctx: VaultRouteContext<TBody>) => Promise<unknown>,
): (request: Request) => Promise<Response> {
    return (request) => {
        const requestId = requestIdFrom(request)
        return runWithRequestId(requestId, () => handleVaultRequest(request, requestId))
    }

    async function handleVaultRequest(request: Request, requestId: string): Promise<Response> {
        let userId: string | null = null
        try {
            const require2FA = options.require2FA ?? true
            const session = await getVaultSession({ require2FA, fresh: Boolean(options.freshSessionMessage) })
            if (!session) {
                // Checked before CSRF and rate limits: tell the client precisely
                // what to do — sign in again, finish 2FA, or sign in at all.
                const reason =
                    options.freshSessionMessage && (await getVaultSession({ require2FA }))
                        ? options.freshSessionMessage
                        : require2FA && (await getVaultSession({ require2FA: false }))
                          ? "Two-factor authentication required"
                          : "Unauthorized"
                logVaultWarn(options.name, reason, { requestId })
                const code =
                    reason === options.freshSessionMessage ? ErrorCodes.SESSION_NOT_FRESH : ErrorCodes.UNAUTHORIZED
                return withNoStore(apiError(reason, code, requestId, 401))
            }
            userId = session.user.id

            const blocked = await enforceVaultRequestGuards({
                request,
                requestId,
                identifier: userId,
                route: options.name,
                csrf: options.csrf,
                rateLimitKey: options.rateLimitKey,
            })
            if (blocked) return blocked

            let body = undefined as TBody
            if (options.body) {
                const parsed = options.body.safeParse(await request.json().catch(() => null))
                if (!parsed.success) {
                    logVaultWarn(options.name, "Invalid request body", { requestId, userId })
                    return withNoStore(apiError("Invalid request body", ErrorCodes.VALIDATION_ERROR, requestId, 400))
                }
                body = parsed.data
            }

            const data = await handler({ request, requestId, session, body })
            return withNoStore(apiSuccess(data, requestId))
        } catch (error) {
            if (error instanceof ApiError && error.statusCode < 500) {
                logVaultWarn(options.name, error.message, { requestId, userId })
                return withNoStore(
                    apiError(
                        error.message,
                        (error.code ?? ErrorCodes.INVALID_REQUEST) as Parameters<typeof apiError>[1],
                        requestId,
                        error.statusCode,
                    ),
                )
            }
            logVaultError(options.name, "Vault request failed", error, { requestId, userId })
            return withNoStore(apiError("Internal server error", ErrorCodes.INTERNAL_ERROR, requestId, 500))
        }
    }
}

/** The request's `organizationId` query parameter; throws ValidationError when missing or malformed. */
export function organizationIdParam(request: Request): string {
    const organizationId = new URL(request.url).searchParams.get("organizationId")
    if (!organizationId || !vaultResourceIdSchema.safeParse(organizationId).success) {
        throw new ValidationError("Invalid organizationId")
    }
    return organizationId
}
