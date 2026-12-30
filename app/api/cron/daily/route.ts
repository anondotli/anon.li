import { type NextRequest, NextResponse } from "next/server"

import { env } from "@/lib/env"
import { validateCronAuth } from "@/lib/infra/cron-auth"
import { createLogger } from "@/lib/logger"
import { publicEnv } from "@/lib/public-env"

const logger = createLogger("CronDaily")

export const dynamic = "force-dynamic"

/**
 * Daily workloads dispatched by this aggregator.
 *
 * One scheduled entry point keeps the scheduler down to two systemd timers
 * (deploy/vps/). Each job is invoked as an internal HTTP call to its own
 * dedicated route, which keeps the reliability model intact: every job still
 * runs as its own request with its own auth scope, Redis lock, and error
 * reporting, so one slow or failing workload cannot block another.
 *
 * Jobs are dispatched concurrently, so a slow one never delays the rest. Each
 * dispatch is bounded by JOB_TIMEOUT_MS so the aggregator always reports
 * per-job results; a timed-out job keeps running in its own request. Jobs that
 * write the same rows (drop deletion in billing and cleanup) already claim them
 * atomically.
 *
 * The weekly heavy-user upsell keeps its own timer
 * (deploy/vps/anonli-cron-weekly.timer).
 */
const DAILY_JOBS = ["domains", "billing", "cleanup", "drip", "crypto-recovery", "business-snapshot"] as const

type JobResult = {
    ok: boolean
    status?: number
    body?: unknown
    error?: string
}

/**
 * Below the 300 seconds Node's fetch waits for response headers, so a slow job
 * is reported as timed out rather than as a network failure.
 */
const JOB_TIMEOUT_MS = 270_000

function getDispatchOrigin(): string {
    // Never derive the destination from req.url / Host while attaching the base
    // CRON_SECRET: a forged host could otherwise exfiltrate the credential.
    const configuredUrl = env.CRON_DISPATCH_ORIGIN || publicEnv.NEXT_PUBLIC_APP_URL

    if (!configuredUrl) {
        throw new Error("No trusted cron dispatch origin is configured")
    }

    return new URL(configuredUrl).origin
}

async function dispatchJob(origin: string, job: string, token: string): Promise<JobResult> {
    try {
        // Always use the base CRON_SECRET: it validates for every scope,
        // even when this route was triggered with a scope-derived token.
        const response = await fetch(`${origin}/api/cron/${job}`, {
            headers: { authorization: `Bearer ${token}` },
            cache: "no-store",
            signal: AbortSignal.timeout(JOB_TIMEOUT_MS),
        })
        let body: unknown
        try {
            body = await response.json()
        } catch {
            body = undefined
        }
        if (!response.ok) {
            logger.error("Daily cron job reported failure", undefined, {
                job,
                status: response.status,
            })
        }
        return { ok: response.ok, status: response.status, body }
    } catch (error) {
        // A dispatch failure (network, timeout) must not affect the other jobs.
        const timedOut = error instanceof Error && error.name === "TimeoutError"
        logger.error(timedOut ? "Daily cron job timed out" : "Daily cron job dispatch failed", error, { job })
        return {
            ok: false,
            error: timedOut
                ? `timed out after ${JOB_TIMEOUT_MS / 1000}s`
                : ((error as Error)?.message ?? "dispatch failed"),
        }
    }
}

async function handleCron(req: NextRequest) {
    if (!validateCronAuth(req, "daily")) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const token = env.CRON_SECRET
    if (!token) {
        // validateCronAuth rejects when the secret is missing, so this is only
        // reachable on a misconfigured env race; fail loudly rather than
        // dispatch unauthenticated requests.
        logger.error("CRON_SECRET is not configured; cannot dispatch daily jobs")
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 })
    }

    let origin: string
    try {
        origin = getDispatchOrigin()
    } catch (error) {
        logger.error("Unable to resolve trusted daily cron dispatch origin", error)
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 })
    }
    const settled = await Promise.all(
        DAILY_JOBS.map(async (job) => [job, await dispatchJob(origin, job, token)] as const),
    )
    const results: Record<string, JobResult> = Object.fromEntries(settled)

    const failed = Object.entries(results)
        .filter(([, result]) => !result.ok)
        .map(([job]) => job)

    return NextResponse.json(
        {
            success: failed.length === 0,
            failed: failed.length > 0 ? failed : undefined,
            results,
        },
        { status: failed.length === 0 ? 200 : 500 },
    )
}

export { handleCron as GET, handleCron as POST }
