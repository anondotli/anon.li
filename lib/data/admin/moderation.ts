import "server-only"

import { Prisma } from "@prisma/client"

import { safeDecryptReportKey } from "@/lib/crypto/report-encryption"
import { prisma } from "@/lib/prisma"
import { AUDIT_ACTIONS } from "@/lib/services/audit"

import {
    type SearchParams,
    type UserRef,
    type AuditLogRow,
    parsePage,
    getStringParam,
    sanitizeSearch,
    getPageMetadata,
    escapeLike,
    prismaPayload,
    ADMIN_PAGE_SIZE,
} from "./shared"

/** Admin read models for abuse reports, takedowns and the audit log. */

type AdminTakedownType = "drop" | "form" | "alias"

export type AdminTakedownRow = {
    type: AdminTakedownType
    id: string
    /** Drop id, form title, or alias address. */
    label: string
    reason: string | null
    takenDownAt: Date | null
    detail: string
    user: UserRef | null
}

const TAKEDOWN_TYPES: AdminTakedownType[] = ["drop", "form", "alias"]

export async function getAdminTakedowns(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))
    const typeParam = getStringParam(searchParams, "type")
    const type = TAKEDOWN_TYPES.includes(typeParam as AdminTakedownType) ? (typeParam as AdminTakedownType) : "all"
    const types = type === "all" ? TAKEDOWN_TYPES : [type]

    // Merging three paginated sources: each contributes its newest
    // page * size rows, which always covers the merged page window.
    const take = page * ADMIN_PAGE_SIZE
    const userSelect = { select: { id: true, email: true, name: true } } as const

    const dropWhere: Prisma.DropWhereInput = {
        takenDown: true,
        ...(search && {
            OR: [
                { id: { contains: search, mode: "insensitive" } },
                { takedownReason: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
    }
    const formWhere: Prisma.FormWhereInput = {
        takenDown: true,
        ...(search && {
            OR: [
                { id: { contains: search, mode: "insensitive" } },
                { title: { contains: search, mode: "insensitive" } },
                { takedownReason: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
    }
    const aliasWhere: Prisma.AliasWhereInput = {
        takenDownAt: { not: null },
        ...(search && {
            OR: [
                { email: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
    }

    const [drops, dropTotal, forms, formTotal, aliases, aliasTotal] = await Promise.all([
        types.includes("drop")
            ? prisma.drop.findMany({
                  where: dropWhere,
                  select: {
                      id: true,
                      takedownReason: true,
                      takenDownAt: true,
                      user: userSelect,
                      _count: { select: { files: true } },
                  },
                  orderBy: { takenDownAt: "desc" },
                  take,
              })
            : [],
        types.includes("drop") ? prisma.drop.count({ where: dropWhere }) : 0,
        types.includes("form")
            ? prisma.form.findMany({
                  where: formWhere,
                  select: {
                      id: true,
                      title: true,
                      takedownReason: true,
                      takenDownAt: true,
                      submissionsCount: true,
                      user: userSelect,
                  },
                  orderBy: { takenDownAt: "desc" },
                  take,
              })
            : [],
        types.includes("form") ? prisma.form.count({ where: formWhere }) : 0,
        types.includes("alias")
            ? prisma.alias.findMany({
                  where: aliasWhere,
                  select: { id: true, email: true, takenDownAt: true, active: true, user: userSelect },
                  orderBy: { takenDownAt: "desc" },
                  take,
              })
            : [],
        types.includes("alias") ? prisma.alias.count({ where: aliasWhere }) : 0,
    ])

    const rows: AdminTakedownRow[] = [
        ...drops.map((drop) => ({
            type: "drop" as const,
            id: drop.id,
            label: drop.id,
            reason: drop.takedownReason,
            takenDownAt: drop.takenDownAt,
            detail: `${drop._count.files} file${drop._count.files === 1 ? "" : "s"}`,
            user: drop.user,
        })),
        ...forms.map((form) => ({
            type: "form" as const,
            id: form.id,
            label: form.title || form.id,
            reason: form.takedownReason,
            takenDownAt: form.takenDownAt,
            detail: `${form.submissionsCount} submission${form.submissionsCount === 1 ? "" : "s"}`,
            user: form.user,
        })),
        ...aliases.map((alias) => ({
            type: "alias" as const,
            id: alias.id,
            label: alias.email,
            // Alias takedowns don't store a reason; the linked report has it.
            reason: null,
            takenDownAt: alias.takenDownAt,
            detail: alias.active ? "active" : "inactive",
            user: alias.user,
        })),
    ]
    rows.sort((a, b) => (b.takenDownAt?.getTime() ?? 0) - (a.takenDownAt?.getTime() ?? 0))

    const total = dropTotal + formTotal + aliasTotal

    return {
        takedowns: rows.slice((page - 1) * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE),
        total,
        search,
        type,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminReports(params: { status?: string; page?: string; type?: string; search?: string }) {
    const status = params.status || "pending"
    const serviceType = params.type || ""
    const search = sanitizeSearch(params.search)
    const page = parsePage(params.page)

    const where: Prisma.AbuseReportWhereInput = {
        ...(status !== "all" && { status }),
        ...(serviceType && serviceType !== "all" && { serviceType }),
        ...(search && {
            OR: [
                { resourceId: { contains: search, mode: "insensitive" } },
                { description: { contains: search, mode: "insensitive" } },
                { contactEmail: { contains: search, mode: "insensitive" } },
            ],
        }),
    }

    // Priority-then-recency ordering must hold ACROSS pages, so it is done in
    // SQL (Prisma can't ORDER BY a CASE): page the ids here, then load rows.
    const conditions: Prisma.Sql[] = []
    if (status !== "all") conditions.push(Prisma.sql`"status" = ${status}`)
    if (serviceType && serviceType !== "all") conditions.push(Prisma.sql`"serviceType" = ${serviceType}`)
    if (search) {
        const like = `%${escapeLike(search)}%`
        conditions.push(
            Prisma.sql`("resourceId" ILIKE ${like} OR "description" ILIKE ${like} OR "contactEmail" ILIKE ${like})`,
        )
    }
    const whereSql = conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}` : Prisma.empty

    const [idRows, total] = await Promise.all([
        prisma.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "abuse_reports"
            ${whereSql}
            ORDER BY CASE "priority" WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'low' THEN 3 ELSE 2 END,
                "createdAt" DESC, "id" DESC
            LIMIT ${ADMIN_PAGE_SIZE} OFFSET ${(page - 1) * ADMIN_PAGE_SIZE}
        `,
        prisma.abuseReport.count({ where }),
    ])

    const ids = idRows.map((row) => row.id)
    const rows =
        ids.length > 0
            ? await prisma.abuseReport.findMany({
                  where: { id: { in: ids } },
                  select: {
                      id: true,
                      serviceType: true,
                      resourceId: true,
                      reason: true,
                      description: true,
                      contactEmail: true,
                      decryptionKey: true,
                      decryptionKeyEncrypted: true,
                      status: true,
                      priority: true,
                      reviewNotes: true,
                      actionTaken: true,
                      reviewedBy: true,
                      reviewedAt: true,
                      createdAt: true,
                  },
              })
            : []
    const byId = new Map(rows.map((row) => [row.id, row]))
    // reporterIp is deliberately not loaded for the list; the detail page has it.
    const reports = ids.flatMap((id) => {
        const row = byId.get(id)
        if (!row) return []
        const { decryptionKeyEncrypted, decryptionKey, ...rest } = row
        return [
            {
                ...rest,
                decryptionKey:
                    decryptionKey && decryptionKeyEncrypted ? safeDecryptReportKey(decryptionKey) : decryptionKey,
            },
        ]
    })

    return {
        reports,
        total,
        status,
        serviceType,
        search,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminAuditLogs(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))
    const action = getStringParam(searchParams, "action") || "all"

    const where: Prisma.AuditLogWhereInput = {
        ...(action !== "all" && { action }),
        ...(search && {
            OR: [
                { action: { contains: search, mode: "insensitive" } },
                { actorId: { contains: search } },
                { targetId: { contains: search } },
                { metadata: { contains: search, mode: "insensitive" } },
            ],
        }),
    }

    const [logs, total] = await Promise.all([
        prismaPayload<Promise<AuditLogRow[]>>(
            prisma.auditLog.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.auditLog.count({ where }),
    ])

    const actorIds = [...new Set(logs.map((log) => log.actorId))]
    const actors =
        actorIds.length > 0
            ? prismaPayload<UserRef[]>(
                  await prisma.user.findMany({
                      where: { id: { in: actorIds } },
                      select: { id: true, email: true, name: true },
                  }),
              )
            : []
    const actorMap = new Map(actors.map((actor) => [actor.id, actor]))

    return {
        logs: logs.map((log) => ({
            ...log,
            actor: actorMap.get(log.actorId) ?? null,
        })),
        // Static list: a DISTINCT over the whole audit_logs table on every page
        // load doesn't scale.
        actions: [...AUDIT_ACTIONS].sort(),
        total,
        search,
        action,
        ...getPageMetadata(total, page),
    }
}
