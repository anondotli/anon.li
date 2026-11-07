import "server-only"

import { prisma } from "@/lib/prisma"

/** Whether the user has finished vault setup (a `userSecurity` row exists). */
export async function hasVaultSecurity(userId: string): Promise<boolean> {
    const security = await prisma.userSecurity.findUnique({
        where: { userId },
        select: { id: true },
    })
    return Boolean(security)
}

/** Whether the user's credential account has a password set (vault setup then asks for it). */
export async function hasCredentialPassword(userId: string): Promise<boolean> {
    const credentialAccount = await prisma.account.findFirst({
        where: {
            userId,
            providerId: "credential",
        },
        select: { password: true },
    })
    return Boolean(credentialAccount?.password)
}
