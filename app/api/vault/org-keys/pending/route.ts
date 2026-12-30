import { listPendingGrants } from "@/lib/services/vault/org-keys"
import { organizationIdParam, vaultRoute } from "@/lib/vault/route"

/**
 * GET ?organizationId= lists members waiting for a team key grant, with their
 * identity keys, so an owner/admin's client can seal the key to each and POST
 * the grants. Owner/admin only.
 */
export const GET = vaultRoute(
    { name: "vault-org-keys-pending", rateLimitKey: "vaultAutoRead" },
    ({ request, session }) => listPendingGrants(session.user, organizationIdParam(request)),
)
