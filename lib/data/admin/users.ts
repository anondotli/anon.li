import "server-only"

import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/prisma"

import {
    type SearchParams,
    type AdminSubscriptionSummary,
    type UserRef,
    parsePage,
    getStringParam,
    sanitizeSearch,
    getPageMetadata,
    getPrimarySubscription,
    getAdminStorageLimit,
    parseFailedStorageKeys,
    prismaPayload,
    ADMIN_PAGE_SIZE,
} from "./shared"

/** Admin read models for user accounts, referrals and deletion requests. */

type AdminUserListRow = {
    id: string
    email: string
    name: string | null
    isAdmin: boolean
    banned: boolean
    banAliasCreation: boolean
    banFileUpload: boolean
    banReason: string | null
    tosViolations: number
    paymentMethod: string
    storageUsed: bigint
    createdAt: Date
    updatedAt: Date
    twoFactorEnabled: boolean
    downgradedAt: Date | null
    subscriptions: AdminSubscriptionSummary[]
    cryptoPayments: Array<{
        id: string
        status: string
        payAmount: number
        payCurrency: string
        actuallyPaid: number | null
        periodEnd: Date | null
        createdAt: Date
    }>
    deletionRequest: { id: string; status: string; requestedAt: Date; completedAt: Date | null } | null
    security: { vaultGeneration: number; passwordSetAt: Date } | null
    _count: { aliases: number; drops: number; recipients: number; domains: number; apiKeys: number }
}

type AdminReferralRow = {
    id: string
    email: string
    name: string | null
    referralClaimedAt: Date | null
    referralPlusUntil: Date | null
    createdAt: Date
    referredBy: { id: string; email: string; name: string | null } | null
}

type AdminUserDetailRow = {
    id: string
    name: string | null
    email: string
    emailVerified: boolean
    image: string | null
    storageUsed: bigint
    storageLimit: bigint
    createdAt: Date
    updatedAt: Date
    isAdmin: boolean
    banned: boolean
    banAliasCreation: boolean
    banFileUpload: boolean
    banReason: string | null
    tosViolations: number
    downgradedAt: Date | null
    paymentMethod: string
    twoFactorEnabled: boolean
    aliases: Array<{
        id: string
        email: string
        active: boolean
        emailsReceived: number
        scheduledForRemovalAt: Date | null
        createdAt: Date
    }>
    drops: Array<{
        id: string
        uploadComplete: boolean
        takenDown: boolean
        disabled: boolean
        downloads: number
        deletedAt: Date | null
        createdAt: Date
        files: Array<{ size: bigint }>
    }>
    subscriptions: Array<
        AdminSubscriptionSummary & {
            id: string
            currentPeriodStart: Date | null
            updatedAt: Date
            userId: string
        }
    >
    cryptoPayments: Array<{
        id: string
        nowPaymentId: string
        invoiceId: string | null
        orderId: string
        payAmount: number
        payCurrency: string
        priceAmount: number
        priceCurrency: string
        actuallyPaid: number | null
        product: string
        tier: string
        planPriceId: string
        status: string
        periodStart: Date | null
        periodEnd: Date | null
        userId: string
        createdAt: Date
        updatedAt: Date
    }>
    deletionRequest: {
        id: string
        userId: string
        status: string
        sessionsDeleted: boolean
        aliasesDeleted: boolean
        domainsDeleted: boolean
        dropsDeleted: boolean
        storageDeleted: boolean
        failedStorageKeys: string | null
        requestedAt: Date
        completedAt: Date | null
    } | null
    security: { vaultGeneration: number; passwordSetAt: Date; updatedAt: Date } | null
    twoFactor: { verified: boolean } | null
    memberships: Array<{ role: string; organization: { id: string; name: string; slug: string } }>
    _count: { aliases: number; drops: number; recipients: number; domains: number; apiKeys: number; sessions: number }
}

type AdminDeletionRequestRow = {
    id: string
    userId: string
    status: string
    sessionsDeleted: boolean
    aliasesDeleted: boolean
    domainsDeleted: boolean
    dropsDeleted: boolean
    storageDeleted: boolean
    failedStorageKeys: string | null
    requestedAt: Date
    completedAt: Date | null
    user: UserRef & { isAdmin: boolean }
}

export async function getAdminUsers(params: { search?: string; filter?: string; page?: string }) {
    const search = sanitizeSearch(params.search)
    const filter = params.filter || "all"
    const page = parsePage(params.page)

    // Search and the "banned" filter are both OR groups — combine them under
    // AND so one doesn't overwrite the other's `OR` key.
    const orGroups: Prisma.UserWhereInput[] = []
    if (search) {
        orGroups.push({
            OR: [
                { email: { contains: search, mode: "insensitive" } },
                { name: { contains: search, mode: "insensitive" } },
                { id: { contains: search } },
            ],
        })
    }
    if (filter === "banned") {
        orGroups.push({ OR: [{ banned: true }, { banAliasCreation: true }, { banFileUpload: true }] })
    }

    const where: Prisma.UserWhereInput = {
        ...(orGroups.length > 0 && { AND: orGroups }),
        ...(filter === "admin" && { isAdmin: true }),
        ...(filter === "active" && { banned: false, banAliasCreation: false, banFileUpload: false }),
        ...(filter === "deleting" && { deletionRequest: { isNot: null } }),
    }

    const [users, total] = await Promise.all([
        prismaPayload<Promise<AdminUserListRow[]>>(
            prisma.user.findMany({
                where,
                select: {
                    id: true,
                    email: true,
                    name: true,
                    isAdmin: true,
                    banned: true,
                    banAliasCreation: true,
                    banFileUpload: true,
                    banReason: true,
                    tosViolations: true,
                    paymentMethod: true,
                    storageUsed: true,
                    createdAt: true,
                    updatedAt: true,
                    twoFactorEnabled: true,
                    downgradedAt: true,
                    subscriptions: {
                        orderBy: { createdAt: "desc" },
                        take: 5,
                        select: {
                            provider: true,
                            providerSubscriptionId: true,
                            providerCustomerId: true,
                            providerPriceId: true,
                            product: true,
                            tier: true,
                            status: true,
                            currentPeriodEnd: true,
                            cancelAtPeriodEnd: true,
                            createdAt: true,
                        },
                    },
                    cryptoPayments: {
                        orderBy: { createdAt: "desc" },
                        take: 1,
                        select: {
                            id: true,
                            status: true,
                            payAmount: true,
                            payCurrency: true,
                            actuallyPaid: true,
                            periodEnd: true,
                            createdAt: true,
                        },
                    },
                    deletionRequest: {
                        select: { id: true, status: true, requestedAt: true, completedAt: true },
                    },
                    security: {
                        select: { vaultGeneration: true, passwordSetAt: true },
                    },
                    _count: {
                        select: {
                            aliases: true,
                            drops: true,
                            recipients: true,
                            domains: true,
                            apiKeys: true,
                        },
                    },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.user.count({ where }),
    ])

    return {
        users: users.map((user) => ({
            ...user,
            primarySubscription: getPrimarySubscription(user.subscriptions),
            storageUsed: user.storageUsed.toString(),
            storageLimit: BigInt(getAdminStorageLimit(user)).toString(),
        })),
        total,
        search,
        filter,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminUserDetail(userId: string) {
    const user = prismaPayload<AdminUserDetailRow | null>(
        await prisma.user.findUnique({
            where: { id: userId },
            include: {
                aliases: {
                    select: {
                        id: true,
                        email: true,
                        active: true,
                        emailsReceived: true,
                        scheduledForRemovalAt: true,
                        createdAt: true,
                    },
                    orderBy: { createdAt: "desc" },
                    take: 10,
                },
                drops: {
                    select: {
                        id: true,
                        uploadComplete: true,
                        takenDown: true,
                        disabled: true,
                        downloads: true,
                        deletedAt: true,
                        createdAt: true,
                        files: {
                            select: { size: true },
                        },
                    },
                    orderBy: { createdAt: "desc" },
                    take: 10,
                },
                subscriptions: {
                    orderBy: { createdAt: "desc" },
                    take: 10,
                },
                cryptoPayments: {
                    orderBy: { createdAt: "desc" },
                    take: 5,
                },
                deletionRequest: true,
                security: {
                    select: {
                        vaultGeneration: true,
                        passwordSetAt: true,
                        updatedAt: true,
                    },
                },
                twoFactor: {
                    select: { verified: true },
                },
                memberships: {
                    select: {
                        role: true,
                        organization: { select: { id: true, name: true, slug: true } },
                    },
                    orderBy: { createdAt: "asc" },
                },
                _count: {
                    select: {
                        aliases: true,
                        drops: true,
                        recipients: true,
                        domains: true,
                        apiKeys: true,
                        sessions: true,
                    },
                },
            },
        }),
    )

    if (!user) {
        return null
    }

    return {
        ...user,
        primarySubscription: getPrimarySubscription(user.subscriptions),
        storageUsed: user.storageUsed.toString(),
        // Effective limit shown in the UI: max(plan, per-user grant column).
        storageLimit: BigInt(getAdminStorageLimit(user)).toString(),
        // Raw per-user grant column, so the manage panel can edit the actual value.
        storageLimitGrant: user.storageLimit.toString(),
        twoFactorVerified: user.twoFactor?.verified ?? false,
        drops: user.drops.map((drop) => ({
            ...drop,
            totalSize: drop.files.reduce((sum, file) => sum + Number(file.size), 0),
        })),
    }
}

export async function getAdminAccessUser(userId: string) {
    return await prisma.user.findUnique({
        where: { id: userId },
        select: { isAdmin: true, banned: true, email: true, name: true },
    })
}

export async function getAdminReferrals(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))

    // A successful referral is a user who has been attributed to a referrer.
    const where: Prisma.UserWhereInput = {
        referredByUserId: { not: null },
        ...(search && {
            OR: [
                { email: { contains: search, mode: "insensitive" } },
                { name: { contains: search, mode: "insensitive" } },
                { referredBy: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
    }

    const now = new Date()

    const [referrals, total, totalReferrals, activePlus, referrerCountRows] = await Promise.all([
        prismaPayload<Promise<AdminReferralRow[]>>(
            prisma.user.findMany({
                where,
                select: {
                    id: true,
                    email: true,
                    name: true,
                    referralClaimedAt: true,
                    referralPlusUntil: true,
                    createdAt: true,
                    referredBy: { select: { id: true, email: true, name: true } },
                },
                orderBy: { referralClaimedAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.user.count({ where }),
        prisma.user.count({ where: { referredByUserId: { not: null } } }),
        prisma.user.count({ where: { referralPlusUntil: { gt: now } } }),
        // COUNT(DISTINCT) in SQL instead of materialising one row per referrer.
        prisma.$queryRaw<Array<{ count: bigint | number }>>`
            SELECT COUNT(DISTINCT "referred_by_user_id") AS count FROM "users" WHERE "referred_by_user_id" IS NOT NULL
        `,
    ])

    return {
        referrals,
        total,
        search,
        stats: {
            totalReferrals,
            totalReferrers: Number(referrerCountRows[0]?.count ?? 0),
            activePlus,
        },
        ...getPageMetadata(total, page),
    }
}

export async function getAdminDeletionRequests(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))
    const status = getStringParam(searchParams, "status") || "all"

    const where: Prisma.DeletionRequestWhereInput = {
        ...(status !== "all" && { status }),
        ...(search && {
            OR: [
                { id: { contains: search } },
                { userId: { contains: search } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
    }

    const [requests, total] = await Promise.all([
        prismaPayload<Promise<AdminDeletionRequestRow[]>>(
            prisma.deletionRequest.findMany({
                where,
                include: {
                    user: { select: { id: true, email: true, name: true, isAdmin: true } },
                },
                orderBy: { requestedAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.deletionRequest.count({ where }),
    ])

    return {
        requests: requests.map((request) => ({
            ...request,
            failedStorageKeyCount: parseFailedStorageKeys(request.failedStorageKeys),
        })),
        total,
        search,
        status,
        ...getPageMetadata(total, page),
    }
}
