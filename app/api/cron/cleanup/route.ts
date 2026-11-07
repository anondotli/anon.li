import { cronRoute } from "@/lib/infra/cron-route"
import { handleCleanupCron } from "@/lib/services/cron/cleanup"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const handler = cronRoute({
    scope: "cleanup",
    lockName: "drop-cleanup",
    lockSeconds: 15 * 60,
    run: handleCleanupCron,
    errorCount: (result) => result.errors?.length ?? 0,
})

export { handler as GET, handler as POST }
