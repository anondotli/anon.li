import { cronRoute } from "@/lib/infra/cron-route"
import { handleBillingCron } from "@/lib/services/cron/billing"

export const dynamic = "force-dynamic"

/** Failures of one task: a task that threw reports `error` instead of a count. */
const failures = (result: { error: string } | { errors: number }) => ("error" in result ? 1 : result.errors)

const handler = cronRoute({
    scope: "billing",
    lockSeconds: 15 * 60,
    run: handleBillingCron,
    errorCount: (result) =>
        failures(result.cryptoExpiry) +
        failures(result.heldCryptoPayments) +
        failures(result.referralPlusLapses) +
        failures(result.scheduling) +
        failures(result.deletion) +
        failures(result.cryptoReminders) +
        failures(result.reconciliation),
})

export { handler as GET, handler as POST }
