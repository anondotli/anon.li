import { z } from "zod"

import { getOwnMemberKey, grantMemberKey } from "@/lib/services/vault/org-keys"
import { organizationIdParam, vaultRoute } from "@/lib/vault/route"
import { vaultResourceIdSchema } from "@/lib/vault/validation"

/**
 * Team vault member keys.
 *
 * GET ?organizationId= returns the caller's own grant (the team key sealed to
 * their identity key) and the team's current generation. Any member may read
 * their own.
 *
 * POST stores a grant an owner/admin's client sealed to another member's
 * identity key. The server only stores and serves ciphertext.
 */

const grantSchema = z
    .object({
        organizationId: vaultResourceIdSchema,
        targetUserId: vaultResourceIdSchema,
        wrappedOrgVaultKey: z.string().min(1).max(4096),
        orgKeyGeneration: z.number().int().positive(),
    })
    .strict()

export const GET = vaultRoute({ name: "vault-org-keys", rateLimitKey: "vaultAutoRead" }, ({ request, session }) =>
    getOwnMemberKey(session.user, organizationIdParam(request)),
)

export const POST = vaultRoute({ name: "vault-org-keys", csrf: true, body: grantSchema }, ({ session, body }) =>
    grantMemberKey(session.user, body),
)
