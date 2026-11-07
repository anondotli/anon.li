import { cronRoute } from "@/lib/infra/cron-route"
import { handleDripCron } from "@/lib/services/cron/drip"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const handler = cronRoute({
    scope: "drip",
    lockSeconds: 15 * 60,
    run: handleDripCron,
    errorCount: (result) => Object.values(result).reduce((sum, stage) => sum + stage.errors, 0),
})

export { handler as GET, handler as POST }
