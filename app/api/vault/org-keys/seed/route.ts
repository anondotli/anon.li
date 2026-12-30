import { z } from "zod"

import { seedOrgKey } from "@/lib/services/vault/org-keys"
import { vaultRoute } from "@/lib/vault/route"
import { vaultResourceIdSchema } from "@/lib/vault/validation"

/**
 * POST seeds a team's key: an owner/admin's client generates the team key,
 * seals it to its own identity key, and stores that grant. Returns the key's
 * generation: 1 for a new team, higher when nobody holds the previous key any
 * more. Single winner; a client that loses the race gets 409 and fetches the
 * winner's key.
 */

const seedSchema = z.object({
    organizationId: vaultResourceIdSchema,
    wrappedOrgVaultKey: z.string().min(1).max(4096),
})

export const POST = vaultRoute({ name: "vault-org-keys-seed", csrf: true, body: seedSchema }, ({ session, body }) =>
    seedOrgKey(session.user, body),
)
