import { NextResponse } from "next/server"

import { requireSession } from "@/lib/api/auth"
import { readApiQuota } from "@/lib/api/quota"
import { orgRequiresTwoFactorSetup } from "@/lib/auth/access-policy"
import { getSession } from "@/lib/auth/session"
import { getOrgLimitContext } from "@/lib/data/auth"
import { getUserById } from "@/lib/data/user"
import { rateLimit } from "@/lib/infra/rate-limit"
import { createLogger } from "@/lib/logger"

const logger = createLogger("UserUsageAPI")

function formatQuota(result: { limit: number; remaining: number; reset: Date }) {
    if (result.limit === -1) {
        return { used: 0, limit: -1, remaining: -1, resetAt: null, unlimited: true }
    }
    const used = result.limit - result.remaining
    return {
        used,
        limit: result.limit,
        remaining: result.remaining,
        resetAt: result.reset.toISOString(),
        unlimited: false,
    }
}

/**
 * GET /api/user/usage
 * Returns the current API usage for Alias, Drop and Form: the user's own, or
 * with `?scope=active` that of the active team, whose keys share one quota.
 */
export async function GET(request: Request) {
    try {
        const session = await requireSession()
        if (!session) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }

        // Rate limit check - use dropList limiter (60/min) for frequent but bounded queries
        const rateLimited = await rateLimit("dropList", session.userId)
        if (rateLimited) return rateLimited

        const active = new URL(request.url).searchParams.get("scope") === "active" ? await getSession() : null
        if (active && orgRequiresTwoFactorSetup(active)) {
            return NextResponse.json({ error: "Your team requires two-factor authentication" }, { status: 403 })
        }

        // The same subject and plan that validateApiKey meters a key against.
        const organizationId = active?.activeOrganizationId
        const subject = organizationId ? await getOrgLimitContext(organizationId) : await getUserById(session.userId)

        if (!subject) {
            return NextResponse.json({ error: "User not found" }, { status: 404 })
        }

        const subjectId = organizationId ?? session.userId
        const [alias, drop, form] = await Promise.all([
            readApiQuota(subjectId, subject, "alias"),
            readApiQuota(subjectId, subject, "drop"),
            readApiQuota(subjectId, subject, "form"),
        ])

        return NextResponse.json(
            {
                alias: formatQuota(alias),
                drop: formatQuota(drop),
                form: formatQuota(form),
            },
            { headers: { "Cache-Control": "private, no-store" } },
        )
    } catch (error) {
        logger.error("Error fetching API usage", error)
        return NextResponse.json({ error: "Failed to fetch usage" }, { status: 500 })
    }
}
