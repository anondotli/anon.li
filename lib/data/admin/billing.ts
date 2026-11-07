import "server-only"

import type { Prisma } from "@prisma/client"

import { CRYPTO_NEEDS_REVIEW_STATUS } from "@/lib/billing/crypto-payment-status"
import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { FREE_TEAM_MEMBER_LIMIT } from "@/lib/org/seats"
import { prisma } from "@/lib/prisma"

import {
    type SearchParams,
    type AdminSubscriptionSummary,
    type UserRef,
    type AuditLogRow,
    parsePage,
    getStringParam,
    sanitizeSearch,
    getPageMetadata,
    prismaPayload,
    ADMIN_PAGE_SIZE,
} from "./shared"

/** Admin read models for subscriptions, crypto payments and organizations. */

type AdminSubscriptionRow = AdminSubscriptionSummary & {
    id: string
    userId: string | null
    organizationId: string | null
    seats: number
    currentPeriodStart: Date | null
    updatedAt: Date
    user: (UserRef & { paymentMethod: string }) | null
    organization: { id: string; name: string; slug: string } | null
}

type AdminCryptoPaymentRow = {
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
    status: string
    periodEnd: Date | null
    createdAt: Date
    user: UserRef
}

type AdminOrgListRow = {
    id: string
    name: string
    slug: string
    createdAt: Date
    _count: { members: number }
    subscriptions: Array<{ seats: number; tier: string; status: string; product: string }>
}

type AdminOrgDetailRow = {
    id: string
    name: string
    slug: string
    logo: string | null
    enforce2FA: boolean
    orgKeyGeneration: number
    keyRotationRecommendedAt: Date | null
    suspendedAt: Date | null
    suspendedReason: string | null
    createdAt: Date
    members: Array<{
        id: string
        role: string
        createdAt: Date
        user: { id: string; email: string; name: string | null }
    }>
    invitations: Array<{
        id: string
        email: string
        role: string | null
        status: string
        expiresAt: Date
        createdAt: Date
        inviter: { id: string; email: string } | null
    }>
    subscriptions: Array<{
        id: string
        provider: string
        providerSubscriptionId: string | null
        product: string
        tier: string
        status: string
        seats: number
        currentPeriodEnd: Date | null
        cancelAtPeriodEnd: boolean
        createdAt: Date
    }>
    _count: {
        aliases: number
        drops: number
        forms: number
        domains: number
        apiKeys: number
        members: number
        invitations: number
    }
}

export async function getAdminBilling(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))
    const status = getStringParam(searchParams, "status") || "all"
    const provider = getStringParam(searchParams, "provider") || "all"

    const where: Prisma.SubscriptionWhereInput = {
        ...(status !== "all" && { status }),
        ...(provider !== "all" && { provider }),
        ...(search && {
            OR: [
                { providerSubscriptionId: { contains: search, mode: "insensitive" } },
                { providerCustomerId: { contains: search, mode: "insensitive" } },
                { providerPriceId: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
                { organization: { name: { contains: search, mode: "insensitive" } } },
                { organization: { slug: { contains: search, mode: "insensitive" } } },
            ],
        }),
    }

    const cryptoSearch: Prisma.CryptoPaymentWhereInput | undefined = search
        ? {
              OR: [
                  { orderId: { contains: search, mode: "insensitive" } },
                  { nowPaymentId: { contains: search, mode: "insensitive" } },
                  { user: { email: { contains: search, mode: "insensitive" } } },
              ],
          }
        : undefined

    const [subscriptions, total, heldCryptoPayments, recentCryptoPayments] = await Promise.all([
        prismaPayload<Promise<AdminSubscriptionRow[]>>(
            prisma.subscription.findMany({
                where,
                include: {
                    user: { select: { id: true, email: true, name: true, paymentMethod: true } },
                    organization: { select: { id: true, name: true, slug: true } },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.subscription.count({ where }),
        // Payments held for review need an admin decision, so they are always
        // listed (regardless of the recent-payments window), oldest first.
        prismaPayload<Promise<AdminCryptoPaymentRow[]>>(
            prisma.cryptoPayment.findMany({
                where: { status: CRYPTO_NEEDS_REVIEW_STATUS, ...cryptoSearch },
                include: { user: { select: { id: true, email: true, name: true } } },
                orderBy: { createdAt: "asc" },
            }),
        ),
        prismaPayload<Promise<AdminCryptoPaymentRow[]>>(
            prisma.cryptoPayment.findMany({
                where: { status: { not: CRYPTO_NEEDS_REVIEW_STATUS }, ...cryptoSearch },
                include: { user: { select: { id: true, email: true, name: true } } },
                orderBy: { createdAt: "desc" },
                take: 10,
            }),
        ),
    ])

    return {
        subscriptions,
        cryptoPayments: [...heldCryptoPayments, ...recentCryptoPayments],
        heldCryptoPaymentCount: heldCryptoPayments.length,
        total,
        search,
        status,
        provider,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminOrganizations(searchParams: SearchParams) {
    const search = sanitizeSearch(getStringParam(searchParams, "search"))
    const page = parsePage(getStringParam(searchParams, "page"))

    const where: Prisma.OrganizationWhereInput = {
        ...(search && {
            OR: [
                { name: { contains: search, mode: "insensitive" } },
                { slug: { contains: search, mode: "insensitive" } },
            ],
        }),
    }

    const [organizations, total, totalOrganizations, totalMembers, activeBusinessSubs] = await Promise.all([
        prismaPayload<Promise<AdminOrgListRow[]>>(
            prisma.organization.findMany({
                where,
                select: {
                    id: true,
                    name: true,
                    slug: true,
                    createdAt: true,
                    _count: { select: { members: true } },
                    subscriptions: {
                        where: { status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] } },
                        orderBy: { seats: "desc" },
                        select: { seats: true, tier: true, status: true, product: true },
                        take: 1,
                    },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.organization.count({ where }),
        prisma.organization.count(),
        prisma.member.count(),
        prisma.subscription.count({
            where: { organizationId: { not: null }, status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] } },
        }),
    ])

    const rows = organizations.map((org) => {
        const subscription = org.subscriptions[0] ?? null
        return {
            id: org.id,
            name: org.name,
            slug: org.slug,
            createdAt: org.createdAt,
            memberCount: org._count.members,
            seatLimit: subscription ? Math.max(subscription.seats, 1) : FREE_TEAM_MEMBER_LIMIT,
            subscription,
        }
    })

    return {
        organizations: rows,
        total,
        search,
        stats: { totalOrganizations, totalMembers, activeBusinessSubs },
        ...getPageMetadata(total, page),
    }
}

export async function getAdminOrgDetail(organizationId: string) {
    const org = prismaPayload<AdminOrgDetailRow | null>(
        await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                name: true,
                slug: true,
                logo: true,
                enforce2FA: true,
                orgKeyGeneration: true,
                keyRotationRecommendedAt: true,
                suspendedAt: true,
                suspendedReason: true,
                createdAt: true,
                members: {
                    select: {
                        id: true,
                        role: true,
                        createdAt: true,
                        user: { select: { id: true, email: true, name: true } },
                    },
                    orderBy: { createdAt: "asc" },
                },
                invitations: {
                    where: { status: "pending" },
                    select: {
                        id: true,
                        email: true,
                        role: true,
                        status: true,
                        expiresAt: true,
                        createdAt: true,
                        inviter: { select: { id: true, email: true } },
                    },
                    orderBy: { createdAt: "desc" },
                },
                subscriptions: {
                    select: {
                        id: true,
                        provider: true,
                        providerSubscriptionId: true,
                        product: true,
                        tier: true,
                        status: true,
                        seats: true,
                        currentPeriodEnd: true,
                        cancelAtPeriodEnd: true,
                        createdAt: true,
                    },
                    orderBy: { createdAt: "desc" },
                },
                _count: {
                    select: {
                        aliases: true,
                        drops: true,
                        forms: true,
                        domains: true,
                        apiKeys: true,
                        members: true,
                        invitations: true,
                    },
                },
            },
        }),
    )

    if (!org) {
        return null
    }

    const activeSubscription =
        org.subscriptions.find(
            (subscription) => subscription.status === "active" || subscription.status === "trialing",
        ) ?? null

    const auditLogs = prismaPayload<AuditLogRow[]>(
        await prisma.auditLog.findMany({
            where: { organizationId },
            orderBy: { createdAt: "desc" },
            take: 25,
        }),
    )

    const actorIds = [...new Set(auditLogs.map((log) => log.actorId))]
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
        ...org,
        activeSubscription,
        seatLimit: activeSubscription ? Math.max(activeSubscription.seats, 1) : FREE_TEAM_MEMBER_LIMIT,
        auditLogs: auditLogs.map((log) => ({
            ...log,
            actor: actorMap.get(log.actorId) ?? null,
        })),
    }
}
