"use server"

import { runSecureAction, type ActionState } from "@/lib/api/safe-action"
import { ConflictError, UnauthorizedError } from "@/lib/errors"
import { DeletionService } from "@/lib/services/deletion"
import { getVaultSession } from "@/lib/vault/server"
import { SESSION_NOT_FRESH_ERROR_CODE } from "@/lib/vault/session-freshness"

/**
 * Delete an account immediately from live systems.
 *
 * No server-side redirect on success: the client must first wipe this
 * browser's vault trust and tell other tabs to sign out, then navigates away
 * itself (a redirect here would skip that cleanup).
 */
export async function deleteAccountAction(): Promise<ActionState> {
    return runSecureAction({ rateLimitKey: "auth" }, async (_data, userId) => {
        // An old, still-valid session must not be enough to erase everything.
        if (!(await getVaultSession({ fresh: true }))) {
            throw new UnauthorizedError(
                "For your security, sign in again before deleting your account.",
                SESSION_NOT_FRESH_ERROR_CODE,
            )
        }

        // Surface a clear, actionable message when the user is the sole
        // owner of a team (the deletion service also hard-blocks this).
        const soleOwnerOrgs = await DeletionService.findSoleOwnerOrganizations(userId)
        if (soleOwnerOrgs.length > 0) {
            const names = soleOwnerOrgs.map((o) => o.name).join(", ")
            throw new ConflictError(
                `You're the sole owner of ${names}. Transfer ownership to another member, or delete the team, before deleting your account.`,
            )
        }

        await DeletionService.requestDeletion(userId)
    })
}
