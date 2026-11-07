import "server-only"

import type { OwnerScope } from "@/lib/auth/ownership"
import { ApiError, NotFoundError } from "@/lib/errors"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { DropService, type CreateDropInput } from "@/lib/services/drop/service"
import { resolveDropKeyBinding } from "@/lib/services/vault/owner-keys"
import { DropOwnerKeyConflictError, persistOwnedDropKey } from "@/lib/vault/drop-owner-keys"

const logger = createLogger("DropCreate")

export interface NewDropOwnerKey {
    wrappedKey: string
    vaultId: string
    vaultGeneration: number
}

/**
 * Create a signed-in owner's Drop together with its owner key: the Drop's
 * content key wrapped to the owner's vault (or to the team key for team
 * Drops), which is what lets the owner reopen it later.
 *
 * The key's binding is validated before the Drop is created, so a stale vault
 * or an unseeded team key fails without side effects. If storing the key still
 * fails, the incomplete Drop is deleted again: a Drop without its owner key
 * could never be managed.
 */
export async function createOwnedDrop(scope: OwnerScope, input: CreateDropInput, ownerKey?: NewDropOwnerKey) {
    const orgBinding = ownerKey ? await resolveDropKeyBinding(scope, ownerKey) : undefined
    const drop = await DropService.createDrop(scope, input)
    if (!ownerKey) return drop

    try {
        await persistOwnedDropKey(
            prisma,
            scope.userId,
            drop.dropId,
            ownerKey.wrappedKey,
            ownerKey.vaultGeneration,
            orgBinding,
        )
    } catch (error) {
        await prisma.drop
            .deleteMany({ where: { id: drop.dropId, userId: scope.userId, uploadComplete: false } })
            .catch((cleanupError: unknown) => {
                logger.error("Failed to roll back drop after key persistence error", cleanupError, {
                    dropId: drop.dropId,
                })
            })
        if (error instanceof DropOwnerKeyConflictError) throw new NotFoundError("Drop key not found")
        logger.error("Failed to persist drop owner key", error, { dropId: drop.dropId, userId: scope.userId })
        throw new ApiError("Failed to store drop encryption key", 500)
    }
    return drop
}
