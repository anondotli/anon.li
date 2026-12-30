import { NextResponse } from "next/server"

import { getRedis } from "@/lib/infra/redis"
import { prisma } from "@/lib/prisma"

// Deep readiness probe. Unlike /api/health (a static "ok" liveness check), this
// runs per request and verifies the app can actually reach its critical
// dependencies — Postgres and Redis. It returns 503 when a dependency is down so
// an uptime monitor / load balancer can tell "process is alive" apart from
// "process can actually serve traffic". Intentionally unauthenticated (monitors
// hit it without secrets); the body is minimal and leaks nothing sensitive.
export const dynamic = "force-dynamic"
export const revalidate = 0

// Below the 5 seconds deploy.sh allows for the whole probe, so a dependency that
// hangs is still reported by name.
const CHECK_TIMEOUT_MS = 3_000

async function isUp(check: () => Promise<unknown>): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(reject, CHECK_TIMEOUT_MS)
    })
    try {
        await Promise.race([check(), deadline])
        return true
    } catch {
        return false
    } finally {
        clearTimeout(timer)
    }
}

export async function GET() {
    const [database, redisOk] = await Promise.all([
        isUp(() => prisma.$queryRaw`SELECT 1`),
        isUp(() => getRedis().get("health:ready")),
    ])

    const healthy = database && redisOk

    return NextResponse.json(
        {
            status: healthy ? "ok" : "degraded",
            checks: {
                database: database ? "ok" : "down",
                redis: redisOk ? "ok" : "down",
            },
            timestamp: new Date().toISOString(),
        },
        {
            status: healthy ? 200 : 503,
            headers: { "cache-control": "no-store" },
        },
    )
}
