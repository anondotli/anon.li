import "server-only"

import { NextResponse } from "next/server"

import { requestIdFrom } from "@/lib/api/request-id"
import { createLogger } from "@/lib/logger"

import { validateCronAuth } from "./cron-auth"
import { withCronLock } from "./cron-lock"
import { runWithRequestId } from "./request-context"

interface CronJob<T extends object> {
    /** Auth scope: the job's derived secret is HMAC(CRON_SECRET, "cron:<scope>"). */
    scope: string
    /** Redis lock name, when it differs from the scope (kept stable across renames). */
    lockName?: string
    /** Crash-safety TTL for the lock; normal runs release it when they finish. */
    lockSeconds: number
    run: () => Promise<T>
    /**
     * Failures inside a run that otherwise completed. Any count above zero
     * responds 500, so the systemd unit fails. Timers do not retry; the error
     * goes to the logger and its error sink.
     */
    errorCount?: (result: T) => number
}

/**
 * Route handler for a scheduled job: authenticates the scoped cron secret,
 * runs the job under a distributed lock (overlapping invocations skip), and
 * responds `{ success, ...result }`.
 */
export function cronRoute<T extends object>(job: CronJob<T>): (request: Request) => Promise<Response> {
    const logger = createLogger(`Cron:${job.scope}`)
    return (request) => runWithRequestId(requestIdFrom(request), () => runJob(request))

    async function runJob(request: Request): Promise<Response> {
        if (!validateCronAuth(request, job.scope)) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
        }
        try {
            const result = await withCronLock(job.lockName ?? job.scope, job.lockSeconds, job.run)
            if (result === null) {
                return NextResponse.json({ success: true, skipped: "lock-held" })
            }
            const errors = job.errorCount?.(result) ?? 0
            if (errors > 0) {
                logger.error("Cron job completed with failures", undefined, { errors })
            }
            return NextResponse.json({ success: errors === 0, ...result }, { status: errors === 0 ? 200 : 500 })
        } catch (error) {
            logger.error("Cron job failed", error)
            return NextResponse.json({ error: "Internal Server Error" }, { status: 500 })
        }
    }
}
