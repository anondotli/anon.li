import "server-only"

import { NotFoundError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"

/** Delete one of the user's sessions (sign out a device); throws NotFoundError when it isn't theirs. */
export async function revokeUserSession(userId: string, sessionId: string): Promise<void> {
    const session = await prisma.session.findUnique({
        where: { id: sessionId },
        select: { userId: true },
    })

    if (!session || session.userId !== userId) {
        throw new NotFoundError("Session not found")
    }

    await prisma.session.delete({ where: { id: sessionId } })
}

/** Delete every session of the user except `keepSessionId`; returns how many were removed. */
export async function revokeOtherUserSessions(userId: string, keepSessionId: string): Promise<number> {
    const result = await prisma.session.deleteMany({
        where: {
            userId,
            id: { not: keepSessionId },
        },
    })
    return result.count
}
