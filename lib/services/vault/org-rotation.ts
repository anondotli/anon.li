import "server-only"

import { Prisma } from "@prisma/client"

import { ConflictError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/services/audit"
import { requireOrgKeyManager } from "@/lib/services/vault/org-keys"
import { hashNullableCiphertext } from "@/lib/vault/ciphertext-hash"
import { getOrgKeyGeneration, type VaultUser } from "@/lib/vault/org-access"

/**
 * Team key rotation (docs/architecture/org-e2ee.md).
 *
 * An owner/admin's client fetches everything sealed to the current team key
 * (listRotationMaterial), re-wraps it to a new key locally, and submits the
 * result (rotateOrgKey). The server only ever moves ciphertext.
 *
 * Team alias labels and notes are encrypted with the team key directly, so
 * they rotate too. The client echoes every listed alias with hashes of the
 * ciphertext it saw; a label edited between listing and submitting fails the
 * rotation with a retryable ROTATION_DATA_CHANGED instead of being reverted or
 * left under the old key. A field without a new value (a legacy label still
 * under its author's personal key) is left as-is.
 *
 * Only owner keys at the generation being replaced take part. Keys below it are
 * sealed to a team key nobody holds any more (see seedOrgKey); requiring those
 * would make rotation impossible for the team.
 */

const aliasesWithMetadata = (organizationId: string) =>
    ({
        where: { organizationId, OR: [{ encryptedLabel: { not: null } }, { encryptedNote: { not: null } }] },
        select: { id: true, encryptedLabel: true, encryptedNote: true },
    }) satisfies Prisma.AliasFindManyArgs

/** Everything wrapped to the current team key: owner keys and alias metadata. */
export async function listRotationMaterial(user: VaultUser, organizationId: string) {
    await requireOrgKeyManager(user, organizationId)
    const current = { organizationId, orgKeyGeneration: await getOrgKeyGeneration(organizationId) }

    const [dropKeys, formKeys, aliasMetadata] = await Promise.all([
        prisma.dropOwnerKey.findMany({ where: current, select: { dropId: true, wrappedKey: true } }),
        prisma.formOwnerKey.findMany({ where: current, select: { formId: true, wrappedKey: true } }),
        prisma.alias.findMany(aliasesWithMetadata(organizationId)),
    ])

    return {
        dropKeys: dropKeys.map((k) => ({ id: k.dropId, wrappedKey: k.wrappedKey })),
        formKeys: formKeys.map((k) => ({ id: k.formId, wrappedKey: k.wrappedKey })),
        aliasMetadata,
    }
}

interface RewrappedKey {
    id: string
    wrappedKey: string
}

interface AliasMetadataRotation {
    id: string
    /** SHA-256 of the ciphertext the client listed (null = the field was empty). */
    previousLabelHash: string | null
    previousNoteHash: string | null
    encryptedLabel?: string
    encryptedNote?: string
}

export interface OrgKeyRotation {
    organizationId: string
    /** The new generation: exactly one above the current one. */
    orgKeyGeneration: number
    memberGrants: { userId: string; wrappedOrgVaultKey: string }[]
    dropKeys: RewrappedKey[]
    formKeys: RewrappedKey[]
    aliasMetadata: AliasMetadataRotation[]
}

class StaleGenerationError extends Error {}
class RotationPayloadMismatchError extends Error {}

/**
 * Require each current server-side id exactly once in the payload. Building
 * the expected set here also guards against duplicate rows from a future query
 * or schema change.
 */
function assertExactIds(expectedIds: Iterable<string>, payloadIds: string[]): void {
    const expected = new Set(expectedIds)
    const supplied = new Set(payloadIds)
    if (
        supplied.size !== payloadIds.length ||
        supplied.size !== expected.size ||
        [...expected].some((id) => !supplied.has(id))
    ) {
        throw new RotationPayloadMismatchError()
    }
}

/**
 * Rotate the team key atomically: bump the generation, re-grant every member,
 * and re-wrap every team owner key and alias field in ONE serializable
 * transaction, so a failure leaves nothing half-rotated (members on the new
 * key while resources are still on the old one would be unreadable).
 *
 * The bump is conditional on the previous generation, so two concurrent
 * rotations can't both commit. Every write is scoped to the organization, so a
 * forged id can't touch another team's or a personal key.
 */
export async function rotateOrgKey(user: VaultUser, rotation: OrgKeyRotation) {
    const { organizationId, orgKeyGeneration, memberGrants, dropKeys, formKeys, aliasMetadata } = rotation
    await requireOrgKeyManager(user, organizationId, { write: true })
    const replacedGeneration = orgKeyGeneration - 1

    try {
        await prisma.$transaction(
            async (tx) => {
                const bumped = await tx.organization.updateMany({
                    where: { id: organizationId, orgKeyGeneration: replacedGeneration },
                    data: { orgKeyGeneration, keyRotationRecommendedAt: null },
                })
                if (bumped.count !== 1) throw new StaleGenerationError()

                // The client built these lists from separate reads. Re-read the
                // authoritative sets inside the transaction and require an exact
                // match: a member joining or leaving, or a resource changing,
                // rolls everything back instead of stranding keys on the old key.
                const [members, currentDropKeys, currentFormKeys] = await Promise.all([
                    tx.member.findMany({
                        // Members without an identity key can't receive a grant
                        // yet; they enter the pending-grant flow once they have one.
                        where: { organizationId, user: { security: { identityPublicKey: { not: null } } } },
                        select: { userId: true },
                    }),
                    tx.dropOwnerKey.findMany({
                        where: { organizationId, orgKeyGeneration: replacedGeneration },
                        select: { dropId: true },
                    }),
                    tx.formOwnerKey.findMany({
                        where: { organizationId, orgKeyGeneration: replacedGeneration },
                        select: { formId: true },
                    }),
                ])
                assertExactIds(
                    members.map((m) => m.userId),
                    memberGrants.map((g) => g.userId),
                )
                assertExactIds(
                    currentDropKeys.map((k) => k.dropId),
                    dropKeys.map((k) => k.id),
                )
                assertExactIds(
                    currentFormKeys.map((k) => k.formId),
                    formKeys.map((k) => k.id),
                )

                for (const g of memberGrants) {
                    await tx.organizationMemberKey.upsert({
                        where: { organizationId_userId: { organizationId, userId: g.userId } },
                        create: {
                            organizationId,
                            userId: g.userId,
                            wrappedOrgVaultKey: g.wrappedOrgVaultKey,
                            orgKeyGeneration,
                        },
                        update: { wrappedOrgVaultKey: g.wrappedOrgVaultKey, orgKeyGeneration },
                    })
                }
                for (const k of dropKeys) {
                    const updated = await tx.dropOwnerKey.updateMany({
                        where: { dropId: k.id, organizationId },
                        data: { wrappedKey: k.wrappedKey, orgKeyGeneration },
                    })
                    if (updated.count !== 1) throw new RotationPayloadMismatchError()
                }
                for (const k of formKeys) {
                    const updated = await tx.formOwnerKey.updateMany({
                        where: { formId: k.id, organizationId },
                        data: { wrappedKey: k.wrappedKey, orgKeyGeneration },
                    })
                    if (updated.count !== 1) throw new RotationPayloadMismatchError()
                }

                // Alias metadata: the payload must cover exactly the team's aliases
                // that carry metadata now, each with the ciphertext the client saw.
                const currentAliases = await tx.alias.findMany(aliasesWithMetadata(organizationId))
                assertExactIds(
                    currentAliases.map((a) => a.id),
                    aliasMetadata.map((a) => a.id),
                )
                const currentById = new Map(currentAliases.map((a) => [a.id, a]))

                for (const a of aliasMetadata) {
                    const currentAlias = currentById.get(a.id)!
                    if (
                        (await hashNullableCiphertext(currentAlias.encryptedLabel)) !== a.previousLabelHash ||
                        (await hashNullableCiphertext(currentAlias.encryptedNote)) !== a.previousNoteHash
                    ) {
                        throw new RotationPayloadMismatchError()
                    }
                    if (a.encryptedLabel === undefined && a.encryptedNote === undefined) continue

                    // Compare-and-swap on the verified ciphertext.
                    const updated = await tx.alias.updateMany({
                        where: {
                            id: a.id,
                            organizationId,
                            encryptedLabel: currentAlias.encryptedLabel,
                            encryptedNote: currentAlias.encryptedNote,
                        },
                        data: {
                            ...(a.encryptedLabel !== undefined ? { encryptedLabel: a.encryptedLabel } : {}),
                            ...(a.encryptedNote !== undefined ? { encryptedNote: a.encryptedNote } : {}),
                        },
                    })
                    if (updated.count !== 1) throw new RotationPayloadMismatchError()
                }
            },
            // One statement per member, key and alias: a large team needs far more
            // than Prisma's 5 s default. Stays under Cloudflare's 100 s response limit.
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000, maxWait: 10_000 },
        )
    } catch (error) {
        const writeConflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034"
        if (
            error instanceof RotationPayloadMismatchError ||
            // A new Drop, Form or alias writes the org row to stop a rotation that
            // doesn't include it; the generation is then still the old one.
            (writeConflict && (await getOrgKeyGeneration(organizationId)) === replacedGeneration)
        ) {
            // Retryable: nothing was committed; re-prepare from fresh data.
            throw new ConflictError("Rotation data changed; refresh and retry", "ROTATION_DATA_CHANGED")
        }
        if (writeConflict || error instanceof StaleGenerationError) {
            throw new ConflictError("Concurrent rotation; refresh and retry")
        }
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2028") {
            // Ran out of time, so the database rolled everything back.
            throw new ConflictError("The rotation took too long and was not applied; try again")
        }
        throw error
    }

    void audit({
        action: "org.vault.rotate",
        actorId: user.id,
        organizationId,
        metadata: {
            orgKeyGeneration,
            members: memberGrants.length,
            dropKeys: dropKeys.length,
            formKeys: formKeys.length,
            aliasMetadata: aliasMetadata.length,
        },
    })

    return {
        organizationId,
        orgKeyGeneration,
        members: memberGrants.length,
        rekeyed: dropKeys.length + formKeys.length,
        aliasMetadata: aliasMetadata.length,
    }
}
