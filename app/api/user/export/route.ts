import { NextResponse } from "next/server"

import { requireSession } from "@/lib/api/auth"
import { buildUserDataExport } from "@/lib/data/user-export"
import { rateLimit } from "@/lib/infra/rate-limit"
import { createLogger } from "@/lib/logger"

const logger = createLogger("UserExportAPI")

/**
 * GET /api/user/export
 * Generates a portable personal-workspace data summary for the authenticated user.
 * Credential secrets, encrypted response payloads, file contents, and team-owned
 * resources are intentionally excluded.
 */
export async function GET() {
    try {
        const result = await requireSession()
        if (!result) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        const userId = result.userId

        // Rate limit check - heavy database operation
        const rateLimited = await rateLimit("userExport", userId)
        if (rateLimited) return rateLimited

        const exportData = await buildUserDataExport(userId)
        if (!exportData) {
            return NextResponse.json({ error: "User not found" }, { status: 404 })
        }

        return new NextResponse(JSON.stringify(exportData, null, 2), {
            headers: {
                "Cache-Control": "private, no-store",
                "Content-Type": "application/json",
                "Content-Disposition": `attachment; filename="anon-li-export-${new Date().toISOString().split("T")[0]}.json"`,
            },
        })
    } catch (error) {
        logger.error("Error exporting user data", error)
        return NextResponse.json({ error: "Failed to export data" }, { status: 500 })
    }
}
