import { cronRoute } from "@/lib/infra/cron-route"
import { handleHeavyUserUpsellCron } from "@/lib/services/cron/heavy-user-upsell"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const handler = cronRoute({
    scope: "heavy-user-upsell",
    lockSeconds: 15 * 60,
    run: handleHeavyUserUpsellCron,
    errorCount: (result) => result.errors,
})

export { handler as GET, handler as POST }
