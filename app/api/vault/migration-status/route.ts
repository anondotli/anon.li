import { getMigrationStatus } from "@/lib/services/vault/account"
import { vaultRoute } from "@/lib/vault/route"

export const GET = vaultRoute(
    { name: "migration-status", require2FA: false, rateLimitKey: "vaultAutoRead" },
    ({ session }) => getMigrationStatus(session.user.id),
)
