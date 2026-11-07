import { NextResponse } from "next/server"

import { validateTurnstileToken } from "@/lib/auth/turnstile"
import { ApiError } from "@/lib/errors"
import { getClientIp, rateLimit } from "@/lib/infra/rate-limit"
import { createLogger } from "@/lib/logger"
import { abuseReportSchema, fileAbuseReport } from "@/lib/services/abuse-report"

const logger = createLogger("ReportAbuseAPI")

export async function POST(req: Request) {
    try {
        // Rate limit by IP: 5 reports per hour
        const ip = await getClientIp()
        const rateLimited = await rateLimit("reportAbuse", ip)
        if (rateLimited) {
            return rateLimited
        }

        const parsed = abuseReportSchema.safeParse(await req.json().catch(() => null))
        if (!parsed.success) {
            return NextResponse.json({ error: "Invalid input. Please check all required fields." }, { status: 400 })
        }

        if (!parsed.data.turnstileToken) {
            return NextResponse.json(
                { error: "Verification required. Please complete the challenge." },
                { status: 400 },
            )
        }
        if (!(await validateTurnstileToken(parsed.data.turnstileToken))) {
            return NextResponse.json({ error: "Bot verification failed. Please try again." }, { status: 400 })
        }

        const { trackingToken, autoResolved } = await fileAbuseReport(parsed.data, ip)

        return NextResponse.json(
            {
                success: true,
                message: autoResolved
                    ? "Report submitted. This content has already been addressed by our team."
                    : "Report submitted successfully. Our team will review it shortly.",
                trackingToken,
            },
            { headers: { "Cache-Control": "private, no-store" } },
        )
    } catch (error) {
        if (error instanceof ApiError && error.statusCode < 500) {
            return NextResponse.json({ error: error.message }, { status: error.statusCode })
        }
        logger.error("Report abuse error", error)
        return NextResponse.json({ error: "Failed to submit report. Please try again later." }, { status: 500 })
    }
}
