import "server-only"

import type { Recipient } from "@prisma/client"

import { ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { prisma } from "@/lib/prisma"

// Type for recipient with alias count from include
type RecipientWithAliasCount = Recipient & { _count: { aliases: number } }

/**
 * Get recipients with alias count within an owner scope.
 */
export async function getRecipientsWithAliasCount(scope: OwnerScope): Promise<RecipientWithAliasCount[]> {
    return (await prisma.recipient.findMany({
        where: ownerWhere(scope),
        include: {
            _count: {
                select: { aliases: true },
            },
        },
        orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    })) as RecipientWithAliasCount[]
}

/**
 * Get verified recipients within a scope (for alias creation dropdown).
 */
export async function getVerifiedRecipients(scope: OwnerScope): Promise<Recipient[]> {
    return await prisma.recipient.findMany({
        where: {
            ...ownerWhere(scope),
            verified: true,
        },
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
    return await prisma.recipient.findFirst({
        where: { id, ...ownerWhere(scope) },
        include: {
            _count: {
                select: { aliases: true },
            },
        },
    })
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
