import "server-only"

import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/prisma"

import {
    type SearchParams,
    type UserRef,
    parsePage,
    getStringParam,
    sanitizeSearch,
    getPageMetadata,
    ADMIN_PAGE_SIZE,
} from "./shared"

/** Admin read models for OAuth apps (MCP connectors). */

type AdminOauthAppRow = {
    id: string
    clientId: string
    name: string
    /** Display label: public/confidential, application type, CIMD. */
    type: string
    /**
     * Client ID Metadata Document client: its client_id is a metadata URL and
     * it is re-registered on the next authorize, so it can be disabled but not
     * meaningfully deleted.
     */
    discovered: boolean
    disabled: boolean
    createdAt: Date
    user: UserRef | null
}

const OAUTH_CLIENT_ROW_SELECT = {
    id: true,
    clientId: true,
    name: true,
    tokenEndpointAuthMethod: true,
    applicationType: true,
    clientDiscoveryId: true,
    disabled: true,
    createdAt: true,
    user: { select: { id: true, email: true, name: true } },
} satisfies Prisma.OauthClientSelect

type OauthClientRowSource = Prisma.OauthClientGetPayload<{ select: typeof OAUTH_CLIENT_ROW_SELECT }>

/** Exported for tests: map an oauth_clients row onto the admin table row. */
export function toAdminOauthAppRow(client: OauthClientRowSource): AdminOauthAppRow {
    const kind = client.tokenEndpointAuthMethod === "none" ? "public" : "confidential"
    const labels = [kind, client.applicationType, client.clientDiscoveryId ? "CIMD" : null].filter(Boolean)
    return {
        id: client.id,
        clientId: client.clientId,
        name: client.name?.trim() || client.clientId,
        type: labels.join(" · "),
        discovered: Boolean(client.clientDiscoveryId),
        disabled: client.disabled === true,
        createdAt: client.createdAt ?? new Date(0),
        user: client.user ?? null,
    }
}

/** Counts live refresh tokens + consents per clientId for a set of apps. */
async function getOauthAppUsage(clientIds: string[]) {
    if (clientIds.length === 0) return new Map<string, { tokens: number; consents: number }>()
    const [tokenGroups, consentGroups] = await Promise.all([
        // JWT access tokens are stateless; a live refresh token is a live grant.
        prisma.oauthRefreshToken.groupBy({
            by: ["clientId"],
            where: { clientId: { in: clientIds }, revoked: null, expiresAt: { gt: new Date() } },
            _count: { _all: true },
        }),
        prisma.oauthConsent.groupBy({
            by: ["clientId"],
            where: { clientId: { in: clientIds } },
            _count: { _all: true },
        }),
    ])
    const usage = new Map<string, { tokens: number; consents: number }>()
    for (const id of clientIds) usage.set(id, { tokens: 0, consents: 0 })
    for (const g of tokenGroups) usage.set(g.clientId, { ...usage.get(g.clientId)!, tokens: g._count._all })
    for (const g of consentGroups) usage.set(g.clientId, { ...usage.get(g.clientId)!, consents: g._count._all })
    return usage
}

export async function getAdminOauthApps(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))
    const filter = getStringParam(searchParams, "filter") || ""

    const where: Prisma.OauthClientWhereInput = {
        ...(search && {
            OR: [
                { name: { contains: search, mode: "insensitive" } },
                { clientId: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
        ...(filter === "disabled" && { disabled: true }),
        ...(filter === "active" && { disabled: { not: true } }),
    }

    const [clients, total] = await Promise.all([
        prisma.oauthClient.findMany({
            where,
            select: OAUTH_CLIENT_ROW_SELECT,
            orderBy: { createdAt: "desc" },
            skip: (page - 1) * ADMIN_PAGE_SIZE,
            take: ADMIN_PAGE_SIZE,
        }),
        prisma.oauthClient.count({ where }),
    ])

    const apps = clients.map(toAdminOauthAppRow)
    const usage = await getOauthAppUsage(apps.map((a) => a.clientId))

    return {
        apps: apps.map((app) => ({ ...app, usage: usage.get(app.clientId) ?? { tokens: 0, consents: 0 } })),
        total,
        search,
        filter,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminOauthAppDetail(appId: string) {
    const client = await prisma.oauthClient.findUnique({
        where: { id: appId },
        select: { ...OAUTH_CLIENT_ROW_SELECT, redirectUris: true, updatedAt: true },
    })

    if (!client) return null

    const app = {
        ...toAdminOauthAppRow(client),
        redirectUris: client.redirectUris,
        updatedAt: client.updatedAt ?? client.createdAt ?? new Date(0),
    }
    const usage = await getOauthAppUsage([app.clientId])
    return { ...app, usage: usage.get(app.clientId) ?? { tokens: 0, consents: 0 } }
}
