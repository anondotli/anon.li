import { cronRoute } from "@/lib/infra/cron-route"
import { handleBusinessSnapshotCron } from "@/lib/services/cron/business-snapshot"

export const dynamic = "force-dynamic"
export const maxDuration = 300

const handler = cronRoute({ scope: "business-snapshot", lockSeconds: 5 * 60, run: handleBusinessSnapshotCron })

export { handler as GET, handler as POST }
