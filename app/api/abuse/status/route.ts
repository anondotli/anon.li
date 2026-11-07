import { NextResponse } from "next/server"

import { getAbuseReportStatus } from "@/lib/data/abuse-report"
import { checkRateLimit, getClientIp, rateLimiters } from "@/lib/infra/rate-limit"

export async function GET(req: Request) {
    const ip = await getClientIp()
    const limited = await checkRateLimit(rateLimiters.reportStatus, `report-status:${ip}`)
    if (limited) return limited

    const { searchParams } = new URL(req.url)
    const token = searchParams.get("token")

    if (!token || token.length !== 32 || !/^[0-9a-f]+$/.test(token)) {
        return NextResponse.json({ error: "Invalid tracking token" }, { status: 400 })
    }

    const report = await getAbuseReportStatus(token)

    if (!report) {
        return NextResponse.json({ error: "Report not found" }, { status: 404 })
    }

    return NextResponse.json(
        {
            status: report.status,
            createdAt: report.createdAt,
        },
        { headers: { "Cache-Control": "private, no-store" } },
    )
}
