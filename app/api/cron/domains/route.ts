import { cronRoute } from "@/lib/infra/cron-route"
import { handleDomainsCron } from "@/lib/services/cron/domains"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const handler = cronRoute({
    scope: "domains",
    lockSeconds: 15 * 60,
    run: handleDomainsCron,
    errorCount: (result) => result.cleanup.errors + result.reverify.errors,
})

export { handler as GET, handler as POST }
