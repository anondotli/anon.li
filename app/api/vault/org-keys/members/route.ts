import { listMemberIdentityKeys } from "@/lib/services/vault/org-keys"
import { organizationIdParam, vaultRoute } from "@/lib/vault/route"

/**
 * GET ?organizationId= lists every member with a published identity key,
 * granted or not: the targets a rotation seals the new team key to.
 * Owner/admin only.
 */
export const GET = vaultRoute({ name: "vault-org-keys-members" }, ({ request, session }) =>
    listMemberIdentityKeys(session.user, organizationIdParam(request)),
)
