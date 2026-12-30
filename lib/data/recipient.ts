import "server-only"

import type { Prisma, Recipient } from "@prisma/client"

import { ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { prisma } from "@/lib/prisma"

/**
 * A recipient for lists. Pages hand these rows to client components, and the
 * token alone proves control of the address, so it must never be in them.
 */
type ListedRecipient = Omit<Recipient, "verificationToken" | "verificationExpiry">
const withoutToken = { verificationToken: true, verificationExpiry: true } as const

/**
 * Every alias that forwards to a recipient: its forwarding rows, plus aliases
 * from before those rows existed, which only have the legacy primary relation.
 */
const aliasCountSelect = {
    aliasRecipients: true,
    aliases: { where: { aliasRecipients: { none: {} } } },
} satisfies Prisma.RecipientCountOutputTypeSelect

function withAliasCount<T extends { _count: { aliasRecipients: number; aliases: number } }>(recipient: T) {
    return { ...recipient, _count: { aliases: recipient._count.aliasRecipients + recipient._count.aliases } }
}

/**
 * Get recipients with alias count within an owner scope.
 */
export async function getRecipientsWithAliasCount(
    scope: OwnerScope,
): Promise<(ListedRecipient & { _count: { aliases: number } })[]> {
    const recipients = await prisma.recipient.findMany({
        where: ownerWhere(scope),
        omit: withoutToken,
        include: { _count: { select: aliasCountSelect } },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    })
    return recipients.map(withAliasCount)
}

/**
 * Get verified recipients within a scope (for alias creation dropdown).
 */
export async function getVerifiedRecipients(scope: OwnerScope): Promise<ListedRecipient[]> {
    return await prisma.recipient.findMany({
        where: {
            ...ownerWhere(scope),
            verified: true,
        },
        omit: withoutToken,
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    })
}

/**
 * Get a recipient by ID within a scope.
 */
export async function getRecipientById(id: string, scope: OwnerScope): Promise<Recipient | null> {
    return await prisma.recipient.findFirst({
        where: { id, ...ownerWhere(scope) },
    })
}

/**
 * Get a recipient by ID with alias count, within a scope.
 */
export async function getRecipientByIdWithAliasCount(
    id: string,
    scope: OwnerScope,
): Promise<(Recipient & { _count: { aliases: number } }) | null> {
    const recipient = await prisma.recipient.findFirst({
        where: { id, ...ownerWhere(scope) },
        include: { _count: { select: aliasCountSelect } },
    })
    return recipient && withAliasCount(recipient)
}

/**
 * Get a recipient by email within a scope.
 */
export async function getRecipientByScopeAndEmail(scope: OwnerScope, email: string): Promise<Recipient | null> {
    return await prisma.recipient.findFirst({
        where: { ...ownerWhere(scope), email },
    })
}

/**
 * Get a recipient by verification token (token is globally unique; no scope).
 */
export async function getRecipientByVerificationToken(token: string): Promise<Recipient | null> {
    return await prisma.recipient.findUnique({
        where: { verificationToken: token },
    })
}

/**
 * Get the default recipient within a scope.
 */
export async function getDefaultRecipient(scope: OwnerScope): Promise<Recipient | null> {
    return await prisma.recipient.findFirst({
        where: { ...ownerWhere(scope), isDefault: true },
    })
}
