import "server-only"

import { prisma } from "@/lib/prisma"

/** Public status (state + filing time) of the abuse report with this tracking token, or null. */
export async function getAbuseReportStatus(trackingToken: string) {
    return prisma.abuseReport.findUnique({
        where: { trackingToken },
        select: {
            status: true,
            createdAt: true,
        },
    })
}
