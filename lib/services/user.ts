import "server-only"

import { prisma } from "@/lib/prisma"

export class UserService {
    static async updateProfile(userId: string, data: { name: string }) {
        await prisma.user.update({
            where: { id: userId },
            data: {
                name: data.name,
            },
        })
    }

    /**
     * Delete every session row for `userId`. The dashboard layout calls this
     * when a session resolved but the user row is gone by the time it reads it
     * (e.g. the account was deleted mid-request), so the orphaned session can't
     * keep reaching the app; it then redirects to /login.
     */
    static async revokeAllSessions(userId: string): Promise<void> {
        await prisma.session.deleteMany({ where: { userId } })
    }

    /** Opt the user out of growth emails (drip + upsell); transactional mail is unaffected. */
    static async unsubscribeFromGrowthEmails(userId: string) {
        await prisma.user.update({
            where: { id: userId },
            data: { dripUnsubscribed: true },
        })
    }
}
