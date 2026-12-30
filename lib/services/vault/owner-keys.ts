import "server-only"

import type { Prisma } from "@prisma/client"

import { ErrorCodes } from "@/lib/api/response"
import { assertCanManage, isOrgScope, ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { getVaultIdentity } from "@/lib/data/vault"
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import { DropOwnerKeyConflictError, persistOwnedDropKey, type OwnerKeyOrgBinding } from "@/lib/vault/drop-owner-keys"
import { requireVaultIdentity } from "@/lib/vault/identity"
import {
    getMemberOrgIds,
    getOrgKeyGeneration,
    isOrgMember,
    requireOrgVaultAccess,
    type VaultUser,
} from "@/lib/vault/org-access"

/**
 * Owner keys: each Drop's and Form's content key, wrapped either to the
 * owner's personal vault key or (for team resources) to the team vault key.
 * The server stores and serves the wrapped key only.
 *
 * Personal keys are readable by their owner; team keys by any member of the
 * team who satisfies the team's vault policy (e.g. enforced 2FA).
 */

const KEY_SELECT = { wrappedKey: true, vaultGeneration: true, organizationId: true, orgKeyGeneration: true } as const

const OWNER_KEY_STORES = {
    drop: {
        notFound: "Drop key not found",
        findKey: (dropId: string) =>
            prisma.dropOwnerKey.findUnique({
                where: { dropId },
                select: { userId: true, dropId: true, ...KEY_SELECT },
            }),
        listForMember: (userId: string, orgIds: string[]) =>
            prisma.dropOwnerKey.findMany({
                where: {
                    OR: [
                        { userId, organizationId: null },
                        ...(orgIds.length ? [{ organizationId: { in: orgIds } }] : []),
                    ],
                },
                orderBy: { updatedAt: "desc" },
                select: { dropId: true, ...KEY_SELECT },
            }),
    },
    form: {
        notFound: "Form key not found",
        findKey: (formId: string) =>
            prisma.formOwnerKey.findUnique({
                where: { formId },
                select: { userId: true, formId: true, ...KEY_SELECT },
            }),
        listForMember: (userId: string, orgIds: string[]) =>
            prisma.formOwnerKey.findMany({
                where: {
                    OR: [
                        { userId, organizationId: null },
                        ...(orgIds.length ? [{ organizationId: { in: orgIds } }] : []),
                    ],
                },
                orderBy: { updatedAt: "desc" },
                select: { formId: true, ...KEY_SELECT },
            }),
    },
} as const

type OwnerKeyKind = keyof typeof OWNER_KEY_STORES

/** One owner key the user may read (their own, or their team's). */
export async function getMemberOwnerKey(kind: OwnerKeyKind, user: VaultUser, resourceId: string) {
    const store = OWNER_KEY_STORES[kind]
    const key = await store.findKey(resourceId)
    const canRead = key
        ? key.organizationId
            ? await isOrgMember(user.id, key.organizationId)
            : key.userId === user.id
        : false
    if (!key || !canRead) throw new NotFoundError(store.notFound)
    if (key.organizationId) {
        await requireOrgVaultAccess({ user, organizationId: key.organizationId })
    }
    const { userId: _owner, ...readable } = key
    return readable
}

/**
 * Every owner key the user may read: their personal keys plus every key of
 * the teams they belong to, except teams whose 2FA policy they don't meet.
 */
export async function listMemberOwnerKeys(kind: OwnerKeyKind, user: VaultUser) {
    const orgIds = await getMemberOrgIds(user.id, { twoFactorEnabled: user.twoFactorEnabled })
    return OWNER_KEY_STORES[kind].listForMember(user.id, orgIds)
}

// ─── Scope-based access (REST API keys acting for a user or a team) ────────

/** Every Drop owner key visible in an owner scope, newest first. */
export async function listScopedDropKeys(scope: OwnerScope) {
    return prisma.dropOwnerKey.findMany({
        where: { ...ownerWhere(scope), drop: ownerWhere(scope) },
        orderBy: { updatedAt: "desc" },
        select: { dropId: true, ...KEY_SELECT },
    })
}

/** One Drop's owner key, if both the key and the Drop are in the owner scope. */
export async function getScopedDropKey(scope: OwnerScope, dropId: string) {
    const key = await prisma.dropOwnerKey.findFirst({
        where: { dropId, ...ownerWhere(scope), drop: ownerWhere(scope) },
        select: { dropId: true, ...KEY_SELECT },
    })
    if (!key) throw new NotFoundError("Drop key not found")
    return key
}

/** A Drop's content key as the client wrapped it, and what it says it wrapped it to. */
export interface NewDropOwnerKey {
    wrappedKey: string
    vaultId: string
    vaultGeneration: number
    /** Generation of the team key it is wrapped to: required in a team, refused in personal scope. */
    orgKeyGeneration?: number
}

function orgKeyGenerationMismatch() {
    return new ConflictError("Team encryption key changed — please retry", ErrorCodes.ORG_KEY_GENERATION_MISMATCH)
}

/**
 * Refuse a dashboard write whose key was wrapped for another workspace than the
 * one it would be stored in. The browser wraps for the team it shows; switching
 * teams in another tab changes only the session. The generation can't tell two
 * teams apart, since each starts at 1.
 */
export function assertWrappedForScope(scope: OwnerScope, orgKeyOrganizationId: string | undefined): void {
    if ((orgKeyOrganizationId ?? null) !== scope.organizationId) {
        // Not ORG_KEY_GENERATION_MISMATCH: its automatic retry would send the same team again.
        throw new ConflictError("Your active team changed. Reload and try again.")
    }
}

/**
 * Where a Drop owner key in this scope is bound. Team Drops are wrapped to the
 * team key, so the binding is the team's current generation; a client that names
 * another one, or none (its key is then wrapped to a personal vault), is
 * refused, because no member could open the key.
 * Personal Drops must be wrapped to the user's current vault, so the claimed
 * vault identity is checked instead.
 */
export async function resolveDropKeyBinding(
    scope: OwnerScope,
    claimed: Omit<NewDropOwnerKey, "wrappedKey">,
): Promise<OwnerKeyOrgBinding | undefined> {
    if (isOrgScope(scope)) {
        if (claimed.orgKeyGeneration === undefined) {
            throw new ValidationError("A team drop's owner key needs org_key_generation")
        }
        const orgKeyGeneration = await getOrgKeyGeneration(scope.organizationId)
        if (orgKeyGeneration < 1) throw new ConflictError("Team encryption key is not set up yet")
        if (claimed.orgKeyGeneration !== orgKeyGeneration) throw orgKeyGenerationMismatch()
        return { organizationId: scope.organizationId, orgKeyGeneration }
    }
    if (claimed.orgKeyGeneration !== undefined) {
        throw new ConflictError("This key is wrapped for a team, but no team is active. Reload and try again.")
    }
    requireVaultIdentity(await getVaultIdentity(scope.userId), claimed)
    return undefined
}

/**
 * Store a Drop's owner key under the binding resolveDropKeyBinding returned.
 * `assertMayReplace` runs before a team Drop's existing key is overwritten.
 */
export async function persistBoundDropKey(
    actorUserId: string,
    dropId: string,
    key: NewDropOwnerKey,
    orgBinding: OwnerKeyOrgBinding | undefined,
    assertMayReplace?: () => void,
): Promise<void> {
    const write = (client: Prisma.TransactionClient) =>
        persistOwnedDropKey(client, actorUserId, dropId, key.wrappedKey, key.vaultGeneration, orgBinding)
    if (!orgBinding) return write(prisma)

    await prisma.$transaction(async (tx) => {
        // Drop before organization, like adding a file: the key's foreign key
        // locks the drop too, and the other order deadlocks with an upload.
        await tx.$queryRaw`SELECT "id" FROM "drops" WHERE "id" = ${dropId} FOR KEY SHARE`

        // Hold the org row so a rotation cannot land between resolving the
        // binding and storing the key. This has to be a real write, not SELECT
        // ... FOR UPDATE: a rotation already waiting for the row took its
        // snapshot before this key existed, and PostgreSQL only makes it fail
        // (and retry) if the row changed.
        const rows = await tx.$queryRaw<Array<{ orgKeyGeneration: number }>>`
            UPDATE "organizations"
            SET "org_key_generation" = "org_key_generation"
            WHERE "id" = ${orgBinding.organizationId}
            RETURNING "org_key_generation" AS "orgKeyGeneration"
        `
        if (rows[0]?.orgKeyGeneration !== orgBinding.orgKeyGeneration) throw orgKeyGenerationMismatch()

        // Checked up front because a failed insert would abort the transaction.
        const existing = await tx.dropOwnerKey.findUnique({ where: { dropId }, select: { organizationId: true } })
        if (existing && existing.organizationId !== orgBinding.organizationId) throw new DropOwnerKeyConflictError()
        if (existing) assertMayReplace?.()

        await write(tx)
    })
}

/**
 * Store the owner key of an existing Drop in the caller's scope. The stored key
 * is the team's only copy, so replacing it takes the same role as deleting the
 * Drop, unless the caller created it.
 */
export async function storeScopedDropKey(scope: OwnerScope, dropId: string, key: NewDropOwnerKey) {
    const drop = await prisma.drop.findFirst({
        where: { id: dropId, ...ownerWhere(scope) },
        select: { userId: true, organizationId: true },
    })
    if (!drop) throw new NotFoundError("Drop not found")

    const orgBinding = await resolveDropKeyBinding(scope, key)
    try {
        await persistBoundDropKey(scope.userId, dropId, key, orgBinding, () => {
            if (drop.userId !== scope.userId) assertCanManage(drop, scope)
        })
    } catch (error) {
        if (error instanceof DropOwnerKeyConflictError) throw new NotFoundError("Drop key not found")
        throw error
    }
    return { dropId, vaultGeneration: key.vaultGeneration, orgBinding }
}
