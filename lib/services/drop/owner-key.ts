import "server-only"

import type { OwnerScope } from "@/lib/auth/ownership"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { DropOwnerKeyConflictError, persistOwnedDropKey } from "@/lib/vault/drop-owner-keys"
import { assertVaultIdentity } from "@/lib/vault/identity"
import { getOrgKeyGeneration } from "@/lib/vault/org-access"

const logger = createLogger("DropOwnerKey")

async function persistDropOwnerKey(
    userId: string,
    dropId: string,
    wrappedKey: string,
    vaultId: string,
    vaultGeneration: number,
) {
    await assertVaultIdentity(userId, vaultId, vaultGeneration)
    await persistOwnedDropKey(prisma, userId, dropId, wrappedKey, vaultGeneration)
}

// Org-context drops: the wrappedKey is wrapped to the ORG vault key (not the
// creator's personal vault), so there is no personal vault identity to assert.
// Ownership is anchored to the org via organizationId; any granted member can
// later open it. We still record the creator (userId). The org key generation is
// resolved SERVER-side (not trusted from the client): a readable wrap must be to
// the current org key, so the recorded generation must be the org's current one.
async function persistOrgDropOwnerKey(
    userId: string,
    dropId: string,
    wrappedKey: string,
    vaultGeneration: number,
    organizationId: string,
) {
    const orgKeyGeneration = await getOrgKeyGeneration(organizationId)
    if (orgKeyGeneration < 1) {
        throw new Error("Team encryption key is not set up yet")
    }
    await persistOwnedDropKey(prisma, userId, dropId, wrappedKey, vaultGeneration, { organizationId, orgKeyGeneration })
}

/**
 * Persist the creator's wrapped owner key for a drop that was just created. In
 * org context the key is wrapped to the org vault key (shared with the team);
 * in personal context it is bound to the user's own vault. A drop without its
 * owner key can never be opened, so on any failure the still-incomplete drop is
 * rolled back and `false` is returned.
 */
export async function storeNewDropOwnerKey(
    scope: OwnerScope,
    dropId: string,
    key: { wrappedKey: string; vaultId: string; vaultGeneration: number },
): Promise<boolean> {
    // Owner key + rollback bind to the creating user.
    const userId = scope.userId

    try {
        if (scope.organizationId) {
            await persistOrgDropOwnerKey(userId, dropId, key.wrappedKey, key.vaultGeneration, scope.organizationId)
        } else {
            await persistDropOwnerKey(userId, dropId, key.wrappedKey, key.vaultId, key.vaultGeneration)
        }
        return true
    } catch (keyError) {
        if (keyError instanceof DropOwnerKeyConflictError) {
            logger.warn("Drop owner key persistence rejected due to ownership conflict", {
                dropId,
                userId,
            })
        }
        logger.error("Failed to persist drop owner key", keyError, { dropId, userId })
        await prisma.drop
            .deleteMany({
                where: {
                    id: dropId,
                    userId,
                    uploadComplete: false,
                },
            })
            .catch((cleanupError) => {
                logger.error("Failed to roll back drop after key persistence error", cleanupError, {
                    dropId,
                    userId,
                })
            })
        return false
    }
}
