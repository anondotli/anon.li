import { cronRoute } from "@/lib/infra/cron-route"
import { handleCryptoRecoveryCron } from "@/lib/services/cron/crypto-recovery"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const handler = cronRoute({
    scope: "crypto-recovery",
    lockSeconds: 15 * 60,
    run: handleCryptoRecoveryCron,
    errorCount: (result) => result.errors,
})

export { handler as GET, handler as POST }
