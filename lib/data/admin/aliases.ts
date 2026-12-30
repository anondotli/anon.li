import "server-only"

import { Prisma } from "@prisma/client"

import { prisma } from "@/lib/prisma"

import {
    type SearchParams,
    type UserRef,
    type SimpleUserRef,
    type AliasRoutingInput,
    parsePage,
    getStringParam,
    sanitizeSearch,
    getPageMetadata,
    prismaPayload,
    ADMIN_PAGE_SIZE,
} from "./shared"

/** Admin read models for aliases, domains, recipients and API keys. */

type AdminAliasListRow = AliasRoutingInput & {
    id: string
    email: string
    active: boolean
    format: string
    emailsReceived: number
    emailsBlocked: number
    lastEmailAt: Date | null
    scheduledForRemovalAt: Date | null
    createdAt: Date
    // Null for an org-owned alias whose creating user was deleted (SetNull).
    user: SimpleUserRef | null
}

type AdminDomainRow = {
    id: string
    domain: string
    verified: boolean
    ownershipVerified: boolean
    mxVerified: boolean
    spfVerified: boolean
    dnsVerified: boolean
    verificationToken: string
    dkimPrivateKey: string | null
    dkimPublicKey: string | null
    dkimSelector: string | null
    dkimVerified: boolean
    catchAll: boolean
    catchAllRecipientId: string | null
    userId: string | null
    organizationId: string | null
    scheduledForRemovalAt: Date | null
    createdAt: Date
    updatedAt: Date
    user: UserRef | null
}

type AdminRecipientRow = {
    id: string
    email: string
    verified: boolean
    isDefault: boolean
    pgpPublicKey: string | null
    pgpFingerprint: string | null
    pgpKeyName: string | null
    userId: string | null
    scheduledForRemovalAt: Date | null
    createdAt: Date
    updatedAt: Date
    user: UserRef | null
}

type AdminApiKeyRow = {
    id: string
    keyPrefix: string
    label: string | null
    createdAt: Date
    lastUsedAt: Date | null
    expiresAt: Date | null
    user: UserRef
}

type AdminAliasDetailRow = AdminAliasListRow & {
    domain: string
    localPart: string
    legacyLabel: string | null
    legacyNote: string | null
    encryptedLabel: string | null
    encryptedNote: string | null
    takenDownAt: Date | null
    updatedAt: Date
}

type AdminDomainAliasRow = {
    id: string
    email: string
    active: boolean
    user: SimpleUserRef | null
}

type AdminRecipientAliasRow = {
    id: string
    email: string
    active: boolean
    encryptedLabel: string | null
    encryptedNote: string | null
    legacyLabel: string | null
    legacyNote: string | null
    user: SimpleUserRef
}

type AdminRecipientDetailRow = Omit<AdminRecipientRow, "_count"> & {
    aliases: AdminRecipientAliasRow[]
    aliasRecipients: Array<{
        ordinal: number
        isPrimary: boolean
        alias: AdminRecipientAliasRow
    }>
}

function mapAliasRecipients(alias: AliasRoutingInput) {
    if (alias.aliasRecipients.length > 0) {
        return alias.aliasRecipients
            .sort((a, b) => a.ordinal - b.ordinal)
            .map((entry) => ({
                ...entry.recipient,
                ordinal: entry.ordinal,
                isPrimary: entry.isPrimary,
                source: "routing" as const,
            }))
    }

    return alias.recipient ? [{ ...alias.recipient, ordinal: 0, isPrimary: true, source: "legacy" as const }] : []
}

export async function getAdminAliases(params: { search?: string; filter?: string; page?: string }) {
    const search = sanitizeSearch(params.search)
    const filter = params.filter || "all"
    const page = parsePage(params.page)

    const where: Prisma.AliasWhereInput = {
        ...(search && {
            OR: [
                { email: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
                { recipient: { email: { contains: search, mode: "insensitive" } } },
                { aliasRecipients: { some: { recipient: { email: { contains: search, mode: "insensitive" } } } } },
            ],
        }),
        ...(filter === "active" && { active: true }),
        ...(filter === "inactive" && { active: false }),
        ...(filter === "scheduled" && { scheduledForRemovalAt: { not: null } }),
    }

    const [aliases, total] = await Promise.all([
        prismaPayload<Promise<AdminAliasListRow[]>>(
            prisma.alias.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
                select: {
                    id: true,
                    email: true,
                    active: true,
                    format: true,
                    emailsReceived: true,
                    emailsBlocked: true,
                    lastEmailAt: true,
                    scheduledForRemovalAt: true,
                    createdAt: true,
                    user: {
                        select: { id: true, email: true },
                    },
                    recipient: {
                        select: { id: true, email: true, verified: true, pgpFingerprint: true },
                    },
                    aliasRecipients: {
                        orderBy: { ordinal: "asc" },
                        select: {
                            ordinal: true,
                            isPrimary: true,
                            recipient: {
                                select: { id: true, email: true, verified: true, pgpFingerprint: true },
                            },
                        },
                    },
                },
            }),
        ),
        prisma.alias.count({ where }),
    ])

    return {
        aliases: aliases.map((alias) => ({
            ...alias,
            recipients: mapAliasRecipients(alias),
        })),
        total,
        search,
        filter,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminDomains(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))
    const filter = getStringParam(searchParams, "filter") || ""

    const where: Prisma.DomainWhereInput = {
        ...(search && {
            OR: [
                { domain: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
        ...(filter === "verified" && { verified: true }),
        ...(filter === "unverified" && { verified: false }),
        ...(filter === "catchall" && { catchAll: true }),
        ...(filter === "scheduled" && { scheduledForRemovalAt: { not: null } }),
    }

    const [domains, total] = await Promise.all([
        prismaPayload<Promise<AdminDomainRow[]>>(
            prisma.domain.findMany({
                where,
                include: {
                    user: { select: { id: true, email: true, name: true } },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.domain.count({ where }),
    ])

    const domainNames = domains.map((domain) => domain.domain)
    const aliasCounts: Array<{ domain: string; _count: { domain: number } }> =
        domainNames.length > 0
            ? prismaPayload<Array<{ domain: string; _count: { domain: number } }>>(
                  await prisma.alias.groupBy({
                      by: ["domain"],
                      where: {
                          domain: { in: domainNames },
                      },
                      _count: {
                          domain: true,
                      },
                  }),
              )
            : []

    const countsMap = new Map<string, number>()
    aliasCounts.forEach((aliasCount) => {
        countsMap.set(aliasCount.domain, aliasCount._count.domain)
    })

    return {
        domains: domains.map((domain) => ({
            ...domain,
            dkimPrivateKey: undefined,
            aliasCount: countsMap.get(domain.domain) ?? 0,
        })),
        total,
        search,
        filter,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminRecipients(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))
    const filter = getStringParam(searchParams, "filter") || ""

    const where: Prisma.RecipientWhereInput = {
        ...(search && {
            OR: [
                { email: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
        ...(filter === "verified" && { verified: true }),
        ...(filter === "unverified" && { verified: false }),
        ...(filter === "pgp" && { pgpPublicKey: { not: null } }),
        ...(filter === "scheduled" && { scheduledForRemovalAt: { not: null } }),
    }

    const [recipients, total] = await Promise.all([
        prismaPayload<Promise<AdminRecipientRow[]>>(
            prisma.recipient.findMany({
                where,
                omit: { verificationToken: true, verificationExpiry: true },
                include: {
                    user: { select: { id: true, email: true, name: true } },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.recipient.count({ where }),
    ])

    // An alias can reference a recipient both via the legacy recipientId and
    // an AliasRecipient routing row — count each alias once.
    const recipientIds = recipients.map((recipient) => recipient.id)
    const aliasCountRows =
        recipientIds.length > 0
            ? await prisma.$queryRaw<Array<{ recipientId: string; count: bigint | number }>>`
            SELECT t."recipientId", COUNT(DISTINCT t."aliasId") AS count
            FROM (
                SELECT "recipientId", "id" AS "aliasId" FROM "aliases"
                WHERE "recipientId" IN (${Prisma.join(recipientIds)})
                UNION
                SELECT "recipientId", "aliasId" FROM "alias_recipients"
                WHERE "recipientId" IN (${Prisma.join(recipientIds)})
            ) t
            GROUP BY t."recipientId"
        `
            : []
    const aliasCounts = new Map(aliasCountRows.map((row) => [row.recipientId, Number(row.count)]))

    return {
        recipients: recipients.map((recipient) => ({
            ...recipient,
            aliasCount: aliasCounts.get(recipient.id) ?? 0,
        })),
        total,
        search,
        filter,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminApiKeys(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))
    const filter = getStringParam(searchParams, "filter") || ""
    const now = new Date()

    // Search and the "active" filter are both OR groups — combine under AND.
    const orGroups: Prisma.ApiKeyWhereInput[] = []
    if (search) {
        orGroups.push({
            OR: [
                { keyPrefix: { contains: search, mode: "insensitive" } },
                { label: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        })
    }
    if (filter === "active") {
        orGroups.push({ OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] })
    }

    const where: Prisma.ApiKeyWhereInput = {
        ...(orGroups.length > 0 && { AND: orGroups }),
        ...(filter === "expired" && { expiresAt: { lt: now } }),
    }

    const [apiKeys, total] = await Promise.all([
        prismaPayload<Promise<AdminApiKeyRow[]>>(
            prisma.apiKey.findMany({
                where,
                select: {
                    id: true,
                    keyPrefix: true,
                    label: true,
                    createdAt: true,
                    lastUsedAt: true,
                    expiresAt: true,
                    user: { select: { id: true, email: true, name: true } },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.apiKey.count({ where }),
    ])

    return {
        apiKeys,
        total,
        search,
        filter,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminAliasDetail(aliasId: string) {
    const alias = prismaPayload<AdminAliasDetailRow | null>(
        await prisma.alias.findUnique({
            where: { id: aliasId },
            include: {
                user: { select: { id: true, email: true, name: true } },
                recipient: { select: { id: true, email: true, verified: true, pgpFingerprint: true } },
                aliasRecipients: {
                    orderBy: { ordinal: "asc" },
                    select: {
                        ordinal: true,
                        isPrimary: true,
                        recipient: {
                            select: { id: true, email: true, verified: true, pgpFingerprint: true },
                        },
                    },
                },
            },
        }),
    )

    if (!alias) {
        return null
    }

    // Domain names are only unique among verified rows; unverified claims of
    // the same name may coexist. The verified row is the one routing mail.
    const domain = await prisma.domain.findFirst({
        where: { domain: alias.domain },
        select: { id: true, domain: true, verified: true, userId: true },
        orderBy: [{ verified: "desc" }, { createdAt: "asc" }],
    })

    return { alias: { ...alias, recipients: mapAliasRecipients(alias) }, domain }
}

export async function getAdminDomainDetail(domainId: string) {
    const domain = prismaPayload<AdminDomainRow | null>(
        await prisma.domain.findUnique({
            where: { id: domainId },
            include: {
                user: { select: { id: true, email: true, name: true } },
            },
        }),
    )

    if (!domain) {
        return null
    }

    // Same owner scoping as AdminService.deleteDomain: these are the aliases a
    // domain delete removes.
    const ownedAliasWhere: Prisma.AliasWhereInput = domain.organizationId
        ? { domain: domain.domain, organizationId: domain.organizationId }
        : { domain: domain.domain, userId: domain.userId, organizationId: null }

    const [aliases, catchAllRecipient, ownedAliasCount] = await Promise.all([
        prismaPayload<Promise<AdminDomainAliasRow[]>>(
            prisma.alias.findMany({
                where: { domain: domain.domain },
                include: { user: { select: { id: true, email: true } } },
                take: 50,
                orderBy: { createdAt: "desc" },
            }),
        ),
        domain.catchAllRecipientId
            ? prisma.recipient.findUnique({
                  where: { id: domain.catchAllRecipientId },
                  select: { id: true, email: true, verified: true },
              })
            : Promise.resolve(null),
        prisma.alias.count({ where: ownedAliasWhere }),
    ])

    return {
        domain: { ...domain, dkimPrivateKey: undefined, catchAllRecipient },
        aliases,
        ownedAliasCount,
    }
}

export async function getAdminRecipientDetail(recipientId: string) {
    const recipient = prismaPayload<AdminRecipientDetailRow | null>(
        await prisma.recipient.findUnique({
            where: { id: recipientId },
            omit: { verificationToken: true, verificationExpiry: true },
            include: {
                user: { select: { id: true, email: true, name: true } },
                aliases: {
                    include: { user: { select: { id: true, email: true } } },
                    orderBy: { createdAt: "desc" },
                    take: 50,
                },
                aliasRecipients: {
                    orderBy: { ordinal: "asc" },
                    take: 50,
                    include: {
                        alias: {
                            include: { user: { select: { id: true, email: true } } },
                        },
                    },
                },
            },
        }),
    )

    if (!recipient) return null

    const routedAliases = recipient.aliasRecipients.map((entry) => ({
        ...entry.alias,
        routingOrdinal: entry.ordinal,
        routingPrimary: entry.isPrimary,
        routingSource: "routing" as const,
    }))
    const routedIds = new Set(routedAliases.map((alias) => alias.id))
    const legacyAliases = recipient.aliases
        .filter((alias) => !routedIds.has(alias.id))
        .map((alias) => ({
            ...alias,
            routingOrdinal: 0,
            routingPrimary: true,
            routingSource: "legacy" as const,
        }))

    return {
        ...recipient,
        aliases: [...routedAliases, ...legacyAliases],
    }
}
