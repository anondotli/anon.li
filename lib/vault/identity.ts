import "server-only"

import { getVaultIdentity } from "@/lib/data/vault"
import { ConflictError, NotFoundError } from "@/lib/errors"

/**
 * Vault identity assertion.
 *
 * Confirms that a caller's claimed vault (`vaultId` + `vaultGeneration`) matches
 * the user's current `UserSecurity` record before wrapped keys are persisted or
 * served. The comparison lives once in {@link checkVaultIdentity}; services,
 * actions and routes throw on a mismatch with {@link requireVaultIdentity} or
 * {@link assertVaultIdentity}.
 */

type VaultIdentityReason = "missing" | "identity" | "generation"

type VaultIdentityCheck = { ok: true } | { ok: false; reason: VaultIdentityReason }

const VAULT_IDENTITY_MESSAGES: Record<VaultIdentityReason, string> = {
    missing: "Vault security is not configured",
    identity: "Vault identity mismatch",
    generation: "Vault generation mismatch",
}

export function vaultIdentityMessage(reason: VaultIdentityReason): string {
    return VAULT_IDENTITY_MESSAGES[reason]
}

/** Pure comparison of a fetched security record against the claimed vault identity. */
function checkVaultIdentity(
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
