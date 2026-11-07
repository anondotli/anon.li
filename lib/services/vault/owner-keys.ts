import "server-only"

import { isOrgScope, ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { ConflictError, NotFoundError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import { DropOwnerKeyConflictError, persistOwnedDropKey } from "@/lib/vault/drop-owner-keys"
import { FormOwnerKeyConflictError, persistOwnedFormKey } from "@/lib/vault/form-owner-keys"
import { checkVaultIdentity, vaultIdentityMessage } from "@/lib/vault/identity"
import { getMemberOrgIds, isOrgMember, requireOrgVaultAccess } from "@/lib/vault/org-access"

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

interface VaultUser {
    id: string
    twoFactorEnabled?: boolean | null
}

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
        prisma.userSecurity.findUnique({ where: { userId }, select: { id: true, vaultGeneration: true } }),
        store.findPersonalResource(userId, input.resourceId),
    ])
    if (!security) throw new NotFoundError(vaultIdentityMessage("missing"))
    const stored = { [store.idField]: input.resourceId, vaultGeneration: input.vaultGeneration }
    if (!resource) {
        if (options.skipMissingResource) return { ...stored, skipped: true }
        throw new NotFoundError(store.resourceNotFound)
    }
    assertVaultIdentity(security, input)

    try {
        await store.persist(userId, input.resourceId, input.wrappedKey, input.vaultGeneration)
    } catch (error) {
        if (store.isConflict(error)) throw new NotFoundError(store.notFound)
        throw error
    }
    return stored
}

function assertVaultIdentity(
    security: { id: string; vaultGeneration: number },
    claimed: { vaultId: string; vaultGeneration: number },
) {
    const check = checkVaultIdentity(security, claimed)
    if (!check.ok) throw new ConflictError(vaultIdentityMessage(check.reason))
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

/**
 * Store the owner key of a Drop in the caller's scope. Team Drops are bound to
 * the team's current vault key generation; personal Drops must match the
 * user's current vault.
 */
export async function storeScopedDropKey(scope: OwnerScope, actorUserId: string, input: PersonalOwnerKeyInput) {
    const drop = await prisma.drop.findFirst({
        where: { id: input.resourceId, ...ownerWhere(scope) },
        select: { id: true },
    })
    if (!drop) throw new NotFoundError("Drop not found")

    let orgBinding: { organizationId: string; orgKeyGeneration: number } | undefined
    if (isOrgScope(scope)) {
        const organization = await prisma.organization.findUnique({
            where: { id: scope.organizationId },
            select: { orgKeyGeneration: true },
        })
        if (!organization || organization.orgKeyGeneration < 1) {
            throw new ConflictError("Team encryption key is not set up yet")
        }
        orgBinding = { organizationId: scope.organizationId, orgKeyGeneration: organization.orgKeyGeneration }
    } else {
        const security = await prisma.userSecurity.findUnique({
            where: { userId: scope.userId },
            select: { id: true, vaultGeneration: true },
        })
        if (!security) throw new NotFoundError(vaultIdentityMessage("missing"))
        assertVaultIdentity(security, input)
    }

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
