import "server-only"

import { createHmac } from "node:crypto"

import type { Prisma } from "@prisma/client"

import type { OwnerScope } from "@/lib/auth/ownership"
import { SHARED_ALIAS_DOMAINS } from "@/lib/data/domain"
import { env } from "@/lib/env"

/**
 * Deleted addresses on anon.li's shared domains stay reserved for their former
 * owner. Services they signed up for keep mailing them, so anyone else who
 * created the address would receive that mail, password resets included. On a
 * custom domain, whoever controls the DNS owns every address, so nothing is
 * recorded there.
 *
 * Only a keyed hash is stored, so the table doesn't reveal deleted addresses.
 */

function hashAddress(email: string): string {
    const key = createHmac("sha256", env.IP_HASH_PEPPER).update("deleted-alias-address").digest()
    return createHmac("sha256", key).update(email.toLowerCase()).digest("hex")
}

/**
 * Limits for a transaction that changes all aliases of an account or team. There
 * can be tens of thousands, too many for Prisma's default of 5 seconds.
 */
export const BULK_ALIAS_TRANSACTION = { timeout: 120_000, maxWait: 10_000 }

/**
 * Reserve the shared-domain addresses among the aliases matching `where`. Call
 * this before deleting those aliases, in the same transaction.
 */
export async function reserveDeletedAliases(
    tx: Pick<Prisma.TransactionClient, "alias" | "$executeRaw">,
    where: Prisma.AliasWhereInput,
): Promise<void> {
    const aliases = await tx.alias.findMany({
        where: { AND: [where, { domain: { in: [...SHARED_ALIAS_DOMAINS] } }] },
        select: { email: true, userId: true, organizationId: true, takenDownAt: true },
    })
    if (aliases.length === 0) return

    // Keyed by hash, because one INSERT can't write the same row twice.
    const reservations = new Map(
        aliases.map((alias) => [
            hashAddress(alias.email),
            {
                // A team's address belongs to the team, not to the member who made it.
                // An alias taken down for abuse must not come back, so it has no owner.
                userId: alias.takenDownAt || alias.organizationId ? null : alias.userId,
                organizationId: alias.takenDownAt ? null : alias.organizationId,
            },
        ]),
    )
    const owners = [...reservations.values()]
    // Raw SQL with array parameters, because createMany takes more than twice as
    // long for thousands of rows. Overwrites a leftover reservation, which could
    // name an earlier owner.
    await tx.$executeRaw`
        INSERT INTO "deleted_aliases" ("address_hash", "former_user_id", "former_organization_id")
        SELECT * FROM unnest(
            ${[...reservations.keys()]}::text[],
            ${owners.map((owner) => owner.userId)}::text[],
            ${owners.map((owner) => owner.organizationId)}::text[]
        )
        ON CONFLICT ("address_hash") DO UPDATE
        SET "former_user_id" = EXCLUDED."former_user_id",
            "former_organization_id" = EXCLUDED."former_organization_id",
            "deleted_at" = EXCLUDED."deleted_at"
    `
}

/** Whether the address was deleted and is still reserved, for its former owner or for nobody. */
export async function isReservedAddress(
    client: Pick<Prisma.TransactionClient, "deletedAlias">,
    email: string,
): Promise<boolean> {
    return (await client.deletedAlias.findUnique({ where: { addressHash: hashAddress(email) } })) !== null
}

/**
 * Give the address back when the scope is its former owner. Returns false when
 * it is reserved for someone else. A person may also recreate an address of
 * their own as a team alias.
 */
export async function releaseReservedAddress(
    tx: Pick<Prisma.TransactionClient, "deletedAlias">,
    scope: OwnerScope,
    email: string,
): Promise<boolean> {
    const addressHash = hashAddress(email)
    const reservation = await tx.deletedAlias.findUnique({ where: { addressHash } })
    if (!reservation) return true

    const isFormerOwner = reservation.formerOrganizationId
        ? reservation.formerOrganizationId === scope.organizationId
        : reservation.formerUserId === scope.userId
    if (!isFormerOwner) return false

    await tx.deletedAlias.delete({ where: { addressHash } })
    return true
}
