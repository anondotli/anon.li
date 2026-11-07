import "server-only"

import type { Alias, User } from "@prisma/client"

import { isWithinScope, ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { prisma } from "@/lib/prisma"

async function getAliasByEmail(email: string): Promise<(Alias & { user: Pick<User, "id" | "banned"> | null }) | null> {
    return await prisma.alias.findUnique({
        where: { email },
        include: {
            user: {
                select: {
                    id: true,
                    banned: true,
                },
            },
        },
    })
}

export async function getAliases(
    scope: OwnerScope,
    options: { limit?: number; offset?: number } = {},
): Promise<Alias[]> {
    const { limit, offset } = options
    return await prisma.alias.findMany({
        where: ownerWhere(scope),
        // id breaks createdAt ties so offset pages never repeat or skip rows.
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...(limit !== undefined ? { take: limit } : {}),
        ...(offset !== undefined ? { skip: offset } : {}),
    })
}

/**
 * Safety bound for the dashboard alias list: the AliasList client component
 * filters/sorts/decrypts the full set in the browser, but Pro accounts have
 * unlimited random aliases, so the server fetch is capped to avoid an unbounded
 * query/payload. (True scale would call for server-side pagination + search;
 * unreachable at current volume.)
 */
const DASHBOARD_ALIAS_RENDER_CAP = 1000

/**
 * Newest-first aliases in a scope for the dashboard list (capped), each with its
 * legacy primary recipient and full ordered forwarding list.
 */
export async function getDashboardAliasList(scope: OwnerScope) {
    return await prisma.alias.findMany({
        where: ownerWhere(scope),
        orderBy: { createdAt: "desc" },
        take: DASHBOARD_ALIAS_RENDER_CAP,
        // `include` returns every scalar, so takenDownAt (admin takedown
        // marker) reaches AliasItem, which shows it and locks re-enabling.
        include: {
            recipient: {
                select: {
                    id: true,
                    email: true,
                    pgpPublicKey: true,
                },
            },
            // Full forwarding list so the UI shows/edits every recipient,
            // not just the legacy primary.
            aliasRecipients: {
                orderBy: { ordinal: "asc" },
                select: {
                    isPrimary: true,
                    recipient: {
                        select: {
                            id: true,
                            email: true,
                            pgpPublicKey: true,
                        },
                    },
                },
            },
        },
    })
}

export async function countAliases(scope: OwnerScope): Promise<number> {
    return await prisma.alias.count({ where: ownerWhere(scope) })
}

/**
 * Usage counts by alias format, computed in the database so callers don't have
 * to load every alias row just to count them (Pro users have unlimited random
 * aliases). Used by the dashboard usage bars.
 */
export async function countAliasesByFormat(
    scope: OwnerScope,
): Promise<{ random: number; custom: number; total: number }> {
    const grouped = await prisma.alias.groupBy({
        by: ["format"],
        where: ownerWhere(scope),
        _count: { _all: true },
    })

    let random = 0
    let custom = 0
    for (const row of grouped) {
        if (row.format === "RANDOM") random = row._count._all
        else if (row.format === "CUSTOM") custom = row._count._all
    }

    return { random, custom, total: random + custom }
}

export async function deleteAliasById(id: string, scope: OwnerScope) {
    return await prisma.alias.deleteMany({
        where: { id, ...ownerWhere(scope) },
    })
}

export async function getAliasById(id: string, scope: OwnerScope): Promise<Alias | null> {
    return await prisma.alias.findFirst({
        where: { id, ...ownerWhere(scope) },
    })
}

/**
 * Resolve an alias identifier that can be either a UUID or an email address.
 */
export async function resolveAlias(identifier: string, scope: OwnerScope) {
    if (identifier.includes("@")) {
        // Alias addresses are stored lowercase; email lookups are case-insensitive.
        const alias = await getAliasByEmail(identifier.trim().toLowerCase())
        return alias && isWithinScope(alias, scope) ? alias : null
    }
    return getAliasById(identifier, scope)
}
