import "server-only"

import type { NextResponse } from "next/server"

import { apiError, ErrorCodes } from "@/lib/api/response"
import { getVaultIdentity } from "@/lib/data/vault"
import { ConflictError, NotFoundError } from "@/lib/errors"

/**
 * Vault identity assertion.
 *
 * Confirms that a caller's claimed vault (`vaultId` + `vaultGeneration`) matches
 * the user's current `UserSecurity` record before wrapped keys are persisted or
 * served. Previously this fetch-and-compare logic was copy-pasted across ~7
 * server actions and API routes with subtly different error surfaces.
 *
 * The comparison lives once in {@link checkVaultIdentity}; callers choose how to
 * surface a failure: services throw with {@link requireVaultIdentity} or
 * {@link assertVaultIdentity}, legacy API routes use {@link vaultIdentityErrorResponse}.
 */

type VaultIdentityReason = "missing" | "identity" | "generation"

export type VaultIdentityCheck = { ok: true } | { ok: false; reason: VaultIdentityReason }

const VAULT_IDENTITY_MESSAGES: Record<VaultIdentityReason, string> = {
    missing: "Vault security is not configured",
    identity: "Vault identity mismatch",
    generation: "Vault generation mismatch",
}

export function vaultIdentityMessage(reason: VaultIdentityReason): string {
    return VAULT_IDENTITY_MESSAGES[reason]
}

/** Pure comparison of a fetched security record against the claimed vault identity. */
export function checkVaultIdentity(
    security: { id: string; vaultGeneration: number } | null | undefined,
    expected: { vaultId: string; vaultGeneration: number },
): VaultIdentityCheck {
    if (!security) return { ok: false, reason: "missing" }
    if (security.id !== expected.vaultId) return { ok: false, reason: "identity" }
    if (security.vaultGeneration !== expected.vaultGeneration) return { ok: false, reason: "generation" }
    return { ok: true }
}

/**
 * Throwing form of {@link checkVaultIdentity}: `NotFoundError` when there is no
 * vault, `ConflictError` when the claim names a stale or foreign vault.
 */
export function requireVaultIdentity(
    security: { id: string; vaultGeneration: number } | null | undefined,
    expected: { vaultId: string; vaultGeneration: number },
): void {
    const result = checkVaultIdentity(security, expected)
    if (!result.ok) {
        const message = vaultIdentityMessage(result.reason)
        throw result.reason === "missing" ? new NotFoundError(message) : new ConflictError(message)
    }
}

/**
 * Fetch the user's vault identity and assert it matches the claimed vault
 * (see {@link requireVaultIdentity}).
 */
export async function assertVaultIdentity(userId: string, vaultId: string, vaultGeneration: number): Promise<void> {
    requireVaultIdentity(await getVaultIdentity(userId), { vaultId, vaultGeneration })
}

/**
 * Map a vault-identity check to an API error response, or `null` when it passes.
 * `missing` → 404; identity/generation mismatch → 409. Callers wrap the returned
 * response with `withNoStore` where the route requires it.
 */
export function vaultIdentityErrorResponse(check: VaultIdentityCheck, requestId: string): NextResponse | null {
    if (check.ok) return null
    const isMissing = check.reason === "missing"
    return apiError(
        vaultIdentityMessage(check.reason),
        isMissing ? ErrorCodes.NOT_FOUND : ErrorCodes.CONFLICT,
        requestId,
        isMissing ? 404 : 409,
    )
}
