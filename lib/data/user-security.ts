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
