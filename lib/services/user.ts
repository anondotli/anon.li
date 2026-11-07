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

    /** Opt the user out of growth emails (drip + upsell); transactional mail is unaffected. */
    static async unsubscribeFromGrowthEmails(userId: string) {
        await prisma.user.update({
            where: { id: userId },
            data: { dripUnsubscribed: true },
        })
    }
}
