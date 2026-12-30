import "server-only"

import { STORAGE_LIMITS, type PaidTier, type Product } from "@/config/plans"
import { effectiveStorageLimit, getDropLimits } from "@/lib/billing/limits"
import { isEntitlingSubscription } from "@/lib/billing/subscription-entitlement"

/** Helpers and row types shared by the admin read models. */

/** Rows per page on every admin list. */
export const ADMIN_PAGE_SIZE = 25

export type SearchParams = { [key: string]: string | string[] | undefined }

export type AdminSubscriptionSummary = {
    provider: string
    providerSubscriptionId: string | null
    providerCustomerId: string | null
    providerPriceId: string | null
    product: string
    tier: string
    status: string
    currentPeriodEnd: Date | null
    cancelAtPeriodEnd: boolean
    createdAt: Date
}

export type UserRef = { id: string; email: string; name: string | null }

export type SimpleUserRef = { id: string; email: string }

type RecipientRef = { id: string; email: string; verified: boolean; pgpFingerprint: string | null }

type AliasRoutingEntry = {
    ordinal: number
    isPrimary: boolean
    recipient: RecipientRef
}

export type AliasRoutingInput = {
    recipient: RecipientRef | null
    aliasRecipients: AliasRoutingEntry[]
}

export type AuditLogRow = {
    id: string
    action: string
    actorId: string
    targetId: string | null
    metadata: string | null
    createdAt: Date
}

const PAID_TIERS = new Set<string>(["plus", "pro"])

const PRODUCTS = new Set<string>(["bundle", "alias", "drop", "form"])

export function parsePage(page?: string) {
    return Math.max(1, parseInt(page || "1", 10) || 1)
}

export function getStringParam(searchParams: SearchParams, key: string) {
    const value = searchParams[key]
    return typeof value === "string" ? value : undefined
}

export function sanitizeSearch(search?: string) {
    return search?.slice(0, 100).trim() || ""
}

export function getPageMetadata(total: number, page: number) {
    const totalPages = Math.ceil(total / ADMIN_PAGE_SIZE)

    return {
        page: Math.min(page, totalPages || 1),
        totalPages,
    }
}

function isPaidTier(tier: string): tier is PaidTier {
    return PAID_TIERS.has(tier)
}

function isProduct(product: string): product is Product {
    return PRODUCTS.has(product)
}

export function getPrimarySubscription(subscriptions: AdminSubscriptionSummary[]) {
    return subscriptions.find((subscription) => isEntitlingSubscription(subscription)) ?? subscriptions[0] ?? null
}

export function getAdminStorageLimit(user: {
    subscriptions: AdminSubscriptionSummary[]
    // Per-user admin-grantable floor (lib/drop/utils.ts getUserAndLimits); the
    // effective limit is max(plan, column). Optional so list-row callers that
    // don't load the column still resolve the plan limit.
    storageLimit?: bigint
}) {
    const subscription = getPrimarySubscription(user.subscriptions)

    const planLimit =
        subscription &&
        isEntitlingSubscription(subscription) &&
        isProduct(subscription.product) &&
        (subscription.product === "bundle" || subscription.product === "drop") &&
        isPaidTier(subscription.tier)
            ? STORAGE_LIMITS[subscription.tier]
            : getDropLimits({
                  subscriptions: user.subscriptions
                      .filter((s) => isEntitlingSubscription(s))
                      .map((s) => ({
                          status: s.status,
                          product: s.product,
                          tier: s.tier,
                          currentPeriodEnd: s.currentPeriodEnd,
                      })),
              }).maxStorage

    return effectiveStorageLimit(planLimit, user.storageLimit)
}

export function parseFailedStorageKeys(value: string | null) {
    if (!value) return null

    try {
        const parsed = JSON.parse(value) as { count?: unknown }
        return typeof parsed.count === "number" ? parsed.count : null
    } catch {
        return null
    }
}

/** Escape LIKE/ILIKE wildcards so user search text matches literally. */
export function escapeLike(value: string) {
    return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

export function prismaPayload<T>(value: unknown): T {
    return value as T
}
