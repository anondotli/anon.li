import "server-only"

import { ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { prisma } from "@/lib/prisma"

export async function getApiKeys(scope: OwnerScope) {
    return await prisma.apiKey.findMany({
        where: ownerWhere(scope),
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            keyPrefix: true,
            label: true,
            createdAt: true,
            lastUsedAt: true,
            expiresAt: true,
        },
    })
}

export async function getApiKeyById(id: string) {
    return await prisma.apiKey.findUnique({
        where: { id },
        select: {
            id: true,
            userId: true,
            organizationId: true,
        },
    })
}
