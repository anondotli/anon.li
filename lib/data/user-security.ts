import "server-only"

import { prisma } from "@/lib/prisma"

/** Whether the user has completed vault setup (a `UserSecurity` row exists). */
export async function hasVaultSecurity(userId: string): Promise<boolean> {
    const security = await prisma.userSecurity.findUnique({
        where: { userId },
        select: { id: true },
    })
    return Boolean(security)
}

/** The user's current vault identity (`UserSecurity` id + generation), or null before vault setup. */
export async function getVaultIdentity(userId: string): Promise<{ id: string; vaultGeneration: number } | null> {
    return prisma.userSecurity.findUnique({
        where: { userId },
        select: { id: true, vaultGeneration: true },
    })
}
