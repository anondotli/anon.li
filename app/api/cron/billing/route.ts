import { cronRoute } from "@/lib/infra/cron-route"
import { handleBillingCron } from "@/lib/services/cron/billing"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const handler = cronRoute({
    scope: "billing",
    lockSeconds: 15 * 60,
    run: handleBillingCron,
    errorCount: (result) =>
        result.scheduling.errors +
        result.deletion.errors +
        result.cryptoReminders.errors +
        ("error" in result.reconciliation ? 1 : result.reconciliation.errors),
})

export { handler as GET, handler as POST }
