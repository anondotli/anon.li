import "server-only"

import { Prisma } from "@prisma/client"

import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/services/audit"
import { hashCiphertext } from "@/lib/vault/ciphertext-hash"
import { getOrgKeyGeneration, isOrgManager, requireOrgVaultAccess, type VaultUser } from "@/lib/vault/org-access"

/**
 * Team vault member keys (docs/architecture/org-e2ee.md).
 *
 * Each team has one org vault key. The server never sees it: every member holds
 * an OrganizationMemberKey row, the org vault key sealed to that member's
 * identity public key. `Organization.orgKeyGeneration` is the authoritative
 * generation (0 = not seeded yet). Owners and admins seed the key and grant it
 * to members; any member can read, or release, their own grant.
 *
 * Every function enforces the team's vault policy (enforced 2FA; no writes
 * while suspended) on top of the role check.
 */

const logger = createLogger("OrgVaultKeys")

const INSUFFICIENT_ROLE = "Insufficient organization role"
const ALREADY_SEEDED = "Team key already seeded"

/** Owner/admin gate for granting, listing and seeding team keys. */
export async function requireOrgKeyManager(user: VaultUser, organizationId: string, options: { write?: boolean } = {}) {
    if (!(await isOrgManager(user.id, organizationId))) throw new ForbiddenError(INSUFFICIENT_ROLE)
    await requireOrgVaultAccess({ user, organizationId, write: options.write })
}

/**
 * The caller's own member key and the team's current generation. A null
 * `memberKey` means the caller hasn't been granted the key yet; a key below
 * `currentGeneration` is stale (they missed a rotation).
 */
export async function getOwnMemberKey(user: VaultUser, organizationId: string) {
    const memberWhere = { organizationId_userId: { organizationId, userId: user.id } }
    const [membership, organization, memberKey] = await Promise.all([
        prisma.member.findUnique({ where: memberWhere, select: { role: true } }),
        prisma.organization.findUnique({ where: { id: organizationId }, select: { orgKeyGeneration: true } }),
        prisma.organizationMemberKey.findUnique({
            where: memberWhere,
            select: { wrappedOrgVaultKey: true, orgKeyGeneration: true },
        }),
    ])
    if (!membership) throw new ForbiddenError("Not a member of this organization")
    await requireOrgVaultAccess({ user, organizationId })

    return { memberKey, currentGeneration: organization?.orgKeyGeneration ?? 0 }
}

interface MemberKeyGrant {
    organizationId: string
    targetUserId: string
    wrappedOrgVaultKey: string
    orgKeyGeneration: number
}

/**
 * Store the org vault key sealed (client-side) to a member's identity key.
 * The grant must be at the team's current generation, so a client holding a
 * stale key can't record a grant nobody can open.
 */
export async function grantMemberKey(user: VaultUser, grant: MemberKeyGrant) {
    const { organizationId, targetUserId, wrappedOrgVaultKey, orgKeyGeneration } = grant
    await requireOrgKeyManager(user, organizationId, { write: true })

    const grantee = await prisma.member.findUnique({
        where: { organizationId_userId: { organizationId, userId: targetUserId } },
        select: { id: true },
    })
    if (!grantee) throw new NotFoundError("Target is not a member of this organization")

    // Seeding generation 1 goes through seedOrgKey.
    const currentGeneration = await getOrgKeyGeneration(organizationId)
    if (currentGeneration < 1) throw new ConflictError("Organization team key is not seeded yet")
    if (orgKeyGeneration !== currentGeneration) {
        throw new ConflictError("Stale org key generation; refresh and retry")
    }

    await prisma.organizationMemberKey.upsert({
        where: { organizationId_userId: { organizationId, userId: targetUserId } },
        create: { organizationId, userId: targetUserId, wrappedOrgVaultKey, orgKeyGeneration },
        update: { wrappedOrgVaultKey, orgKeyGeneration },
    })

    void audit({
        action: "org.vault.grant",
        actorId: user.id,
        targetId: targetUserId,
        organizationId,
        metadata: { orgKeyGeneration },
    })

    return { organizationId, userId: targetUserId, orgKeyGeneration }
}

/** Members who have published an identity public key, with that key. */
const membersWithIdentityKeys = (organizationId: string) =>
    prisma.member
        .findMany({
            where: { organizationId, user: { security: { identityPublicKey: { not: null } } } },
            select: { userId: true, user: { select: { security: { select: { identityPublicKey: true } } } } },
        })
        .then((members) =>
            members.flatMap((m) => {
                const identityPublicKey = m.user.security?.identityPublicKey
                return identityPublicKey ? [{ userId: m.userId, identityPublicKey }] : []
            }),
        )

/**
 * Members waiting for a grant: they have an identity key but no grant at the
 * current generation. There is no queue table; a missing or stale grant is the
 * pending state. `seeded` is false while nobody holds the current team key, so
 * an owner/admin's client has to seed one (seedOrgKey).
 */
export async function listPendingGrants(user: VaultUser, organizationId: string) {
    await requireOrgKeyManager(user, organizationId)

    const [currentGeneration, members, granted] = await Promise.all([
        getOrgKeyGeneration(organizationId),
        membersWithIdentityKeys(organizationId),
        prisma.organizationMemberKey.findMany({
            where: { organizationId },
            select: { userId: true, orgKeyGeneration: true },
        }),
    ])

    // A member holding a stale-generation grant is pending again and is
    // re-granted on the next reconcile.
    const currentGrantUserIds = new Set(
        granted.filter((g) => g.orgKeyGeneration >= currentGeneration).map((g) => g.userId),
    )
    const pending = members.filter((m) => !currentGrantUserIds.has(m.userId))

    return { pending, seeded: currentGeneration > 0 && currentGrantUserIds.size > 0, currentGeneration }
}

/**
 * Every member with an identity key, granted or not: the targets a rotation
 * seals the new team key to.
 */
export async function listMemberIdentityKeys(user: VaultUser, organizationId: string) {
    await requireOrgKeyManager(user, organizationId)
    return { members: await membersWithIdentityKeys(organizationId) }
}

class AlreadySeededError extends Error {}

/**
 * Seed the team key: advance the team's generation by one and store the
 * seeder's own grant, in one transaction. Single winner: when two admins race,
 * the loser gets a ConflictError and should fetch the winner's key instead.
 *
 * A team is seeded when it is new (generation 0), and again when nobody holds
 * the current key any more, e.g. its only holder reset their password. That key
 * is gone for good and what it encrypted stays unreadable, but without a new
 * one the team could never encrypt anything again.
 */
export async function seedOrgKey(user: VaultUser, input: { organizationId: string; wrappedOrgVaultKey: string }) {
    const { organizationId, wrappedOrgVaultKey } = input
    await requireOrgKeyManager(user, organizationId, { write: true })

    const [currentGeneration, newestGrant] = await Promise.all([
        getOrgKeyGeneration(organizationId),
        prisma.organizationMemberKey.findFirst({
            where: { organizationId },
            select: { orgKeyGeneration: true },
            orderBy: { orgKeyGeneration: "desc" },
        }),
    ])

    // A current grant means the team key is in use. Never mint a second key
    // (members would split across two keys at one generation).
    // Older data can have grants at generation N while the team sits at 0;
    // raise the team's generation to the highest grant (never lowering it) so
    // the caller's client fetches the real key instead of seeding again.
    if (newestGrant && newestGrant.orgKeyGeneration >= currentGeneration) {
        const repaired = await prisma.organization.updateMany({
            where: { id: organizationId, orgKeyGeneration: { lt: newestGrant.orgKeyGeneration } },
            data: { orgKeyGeneration: newestGrant.orgKeyGeneration },
        })
        if (repaired.count > 0) {
            logger.warn("Repaired lagging org key generation on seed", {
                organizationId,
                generation: newestGrant.orgKeyGeneration,
            })
        }
        throw new ConflictError(ALREADY_SEEDED)
    }

    const orgKeyGeneration = currentGeneration + 1
    try {
        await prisma.$transaction(async (tx) => {
            const bumped = await tx.organization.updateMany({
                where: { id: organizationId, orgKeyGeneration: currentGeneration },
                data: { orgKeyGeneration },
            })
            if (bumped.count === 0) throw new AlreadySeededError()
            // Look again now that the generation is locked: a seed or rotation
            // that committed between the two reads above has left a holder.
            const holder = await tx.organizationMemberKey.findFirst({
                where: { organizationId, orgKeyGeneration: { gte: currentGeneration } },
                select: { id: true },
            })
            if (holder) throw new AlreadySeededError()
            // Upsert: the seeder may still have a grant from an older generation.
            await tx.organizationMemberKey.upsert({
                where: { organizationId_userId: { organizationId, userId: user.id } },
                create: { organizationId, userId: user.id, wrappedOrgVaultKey, orgKeyGeneration },
                update: { wrappedOrgVaultKey, orgKeyGeneration },
            })
        })
    } catch (error) {
        // A unique-constraint race on the self-grant also means another seed won.
        const lostRace =
            error instanceof AlreadySeededError ||
            (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
        if (lostRace) throw new ConflictError(ALREADY_SEEDED)
        throw error
    }

    const reseed = currentGeneration > 0
    if (reseed) {
        logger.warn("Seeded a new team key because nobody held the previous one", { organizationId, orgKeyGeneration })
    }
    void audit({
        action: "org.vault.grant",
        actorId: user.id,
        targetId: user.id,
        organizationId,
        metadata: { orgKeyGeneration, seed: true, ...(reseed ? { reseed: true } : {}) },
    })

    return { organizationId, orgKeyGeneration }
}

interface OwnGrantRelease {
    organizationId: string
    /** The generation of the grant the client failed to open. */
    orgKeyGeneration: number
    /** SHA-256 (base64url) of that grant's sealed key. */
    wrappedKeyHash: string
}

/**
 * Delete the caller's own grant when their client can no longer open it (it
 * was sealed to an identity key they have since replaced). They then show up as
 * pending and the next reconcile re-grants the key.
 *
 * Compare-and-delete: if the grant changed since the client read it (an admin
 * re-granted meanwhile), nothing is deleted. The team's last current grant is
 * never released, because nobody could re-grant it.
 */
export async function releaseOwnMemberKey(user: VaultUser, release: OwnGrantRelease) {
    const { organizationId, orgKeyGeneration, wrappedKeyHash } = release
    const userId = user.id
    await requireOrgVaultAccess({ user, organizationId })

    const grant = await prisma.organizationMemberKey.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: { wrappedOrgVaultKey: true, orgKeyGeneration: true },
    })
    if (!grant) return { organizationId, released: 0 }

    if (
        grant.orgKeyGeneration !== orgKeyGeneration ||
        (await hashCiphertext(grant.wrappedOrgVaultKey)) !== wrappedKeyHash
    ) {
        throw new ConflictError("Your team key grant has changed; reload and try again")
    }

    const currentGeneration = await getOrgKeyGeneration(organizationId)
    if (currentGeneration > 0 && grant.orgKeyGeneration >= currentGeneration) {
        const otherHolders = await prisma.organizationMemberKey.count({
            where: { organizationId, userId: { not: userId }, orgKeyGeneration: { gte: currentGeneration } },
        })
        if (otherHolders === 0) {
            logger.warn("Refused to release the last current org key grant", {
                userId,
                organizationId,
                orgKeyGeneration,
            })
            throw new ConflictError(
                "No other team member holds the current team key, so it was not released. Contact support.",
                "ORG_KEY_LAST_HOLDER",
            )
        }
    }

    // Conditional on the exact row verified above, so a concurrent re-grant
    // is never deleted.
    const result = await prisma.organizationMemberKey.deleteMany({
        where: {
            organizationId,
            userId,
            orgKeyGeneration: grant.orgKeyGeneration,
            wrappedOrgVaultKey: grant.wrappedOrgVaultKey,
        },
    })

    logger.warn("Member released an unopenable org key grant", {
        userId,
        organizationId,
        orgKeyGeneration,
        deleted: result.count,
    })

    return { organizationId, released: result.count }
}
