import "server-only"

import { isOrgScope, ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { getVaultIdentity } from "@/lib/data/vault"
import { ConflictError, NotFoundError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import { DropOwnerKeyConflictError, persistOwnedDropKey } from "@/lib/vault/drop-owner-keys"
import { FormOwnerKeyConflictError, persistOwnedFormKey } from "@/lib/vault/form-owner-keys"
import { requireVaultIdentity, vaultIdentityMessage } from "@/lib/vault/identity"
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
        idField: "dropId",
        notFound: "Drop key not found",
        resourceNotFound: "Drop not found",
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
        findPersonalResource: (userId: string, id: string) =>
            prisma.drop.findFirst({ where: { id, userId, organizationId: null }, select: { id: true } }),
        persist: (userId: string, id: string, wrappedKey: string, vaultGeneration: number) =>
            persistOwnedDropKey(prisma, userId, id, wrappedKey, vaultGeneration),
        isConflict: (error: unknown) => error instanceof DropOwnerKeyConflictError,
    },
    form: {
        idField: "formId",
        notFound: "Form key not found",
        resourceNotFound: "Form not found",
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
        findPersonalResource: (userId: string, id: string) =>
            prisma.form.findFirst({ where: { id, userId, organizationId: null }, select: { id: true } }),
        persist: (userId: string, id: string, wrappedKey: string, vaultGeneration: number) =>
            persistOwnedFormKey(prisma, userId, id, wrappedKey, vaultGeneration),
        isConflict: (error: unknown) => error instanceof FormOwnerKeyConflictError,
    },
} as const

export type OwnerKeyKind = keyof typeof OWNER_KEY_STORES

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

interface PersonalOwnerKeyInput {
    resourceId: string
    wrappedKey: string
    vaultId: string
    vaultGeneration: number
}

/**
 * Store the owner key of the user's personal Drop or Form, wrapped to their
 * current vault. With `skipMissingResource` (vault migration), a resource that
 * no longer exists is reported as skipped instead of failing.
 */
export async function storePersonalOwnerKey(
    kind: OwnerKeyKind,
    userId: string,
    input: PersonalOwnerKeyInput,
    options: { skipMissingResource?: boolean } = {},
) {
    const store = OWNER_KEY_STORES[kind]
    const [security, resource] = await Promise.all([
        getVaultIdentity(userId),
        store.findPersonalResource(userId, input.resourceId),
    ])
    if (!security) throw new NotFoundError(vaultIdentityMessage("missing"))
    const stored = { [store.idField]: input.resourceId, vaultGeneration: input.vaultGeneration }
    if (!resource) {
        if (options.skipMissingResource) return { ...stored, skipped: true }
        throw new NotFoundError(store.resourceNotFound)
    }
    requireVaultIdentity(security, input)

    try {
        await store.persist(userId, input.resourceId, input.wrappedKey, input.vaultGeneration)
    } catch (error) {
        if (store.isConflict(error)) throw new NotFoundError(store.notFound)
        throw error
    }
    return stored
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

export interface DropKeyOrgBinding {
    organizationId: string
    orgKeyGeneration: number
}

/**
 * Where a Drop owner key in this scope is bound. Team Drops are wrapped to the
 * team key, so the binding is the team's current generation (resolved here,
 * never trusted from the client). Personal Drops must be wrapped to the user's
 * current vault, so the claimed vault identity is checked instead.
 */
export async function resolveDropKeyBinding(
    scope: OwnerScope,
    claimed: { vaultId: string; vaultGeneration: number },
): Promise<DropKeyOrgBinding | undefined> {
    if (isOrgScope(scope)) {
        const orgKeyGeneration = await getOrgKeyGeneration(scope.organizationId)
        if (orgKeyGeneration < 1) throw new ConflictError("Team encryption key is not set up yet")
        return { organizationId: scope.organizationId, orgKeyGeneration }
    }
    requireVaultIdentity(await getVaultIdentity(scope.userId), claimed)
    return undefined
}

/** Store the owner key of an existing Drop in the caller's scope. */
export async function storeScopedDropKey(scope: OwnerScope, actorUserId: string, input: PersonalOwnerKeyInput) {
    const drop = await prisma.drop.findFirst({
        where: { id: input.resourceId, ...ownerWhere(scope) },
        select: { id: true },
    })
    if (!drop) throw new NotFoundError("Drop not found")

    const orgBinding = await resolveDropKeyBinding(scope, input)
    try {
        await persistOwnedDropKey(
            prisma,
            actorUserId,
            input.resourceId,
            input.wrappedKey,
            input.vaultGeneration,
            orgBinding,
        )
    } catch (error) {
        if (error instanceof DropOwnerKeyConflictError) throw new NotFoundError("Drop key not found")
        throw error
    }
    return { dropId: input.resourceId, vaultGeneration: input.vaultGeneration, orgBinding }
}
