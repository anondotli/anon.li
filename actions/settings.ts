"use server"

import { ConflictError } from "@/lib/api-error-utils"
import { DeletionService } from "@/lib/services/deletion"
import { runSecureAction, type ActionState } from "@/lib/safe-action"

/**
 * Delete an account immediately from live systems.
 *
 * No server-side redirect on success: the client must first wipe this
 * browser's vault trust and tell other tabs to sign out, then navigates away
 * itself (a redirect here would skip that cleanup).
 */
export async function deleteAccountAction(): Promise<ActionState> {
    return runSecureAction(
        { rateLimitKey: "auth" },
        async (_data, userId) => {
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
        },
    )
}
