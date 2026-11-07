import { z } from "zod"

import { ValidationError } from "@/lib/errors"
import { releaseOwnMemberKey } from "@/lib/services/vault/org-keys"
import { CIPHERTEXT_HASH_PATTERN } from "@/lib/vault/ciphertext-hash"
import { vaultRoute } from "@/lib/vault/route"
import { vaultResourceIdSchema } from "@/lib/vault/validation"

/**
 * DELETE ?organizationId=&orgKeyGeneration=&wrappedKeyHash= releases the
 * caller's own grant when their client can no longer open it, so the next
 * reconcile re-grants the team key to their current identity key. The query
 * names the exact grant (generation and SHA-256 of the sealed key); a grant
 * that changed meanwhile is kept (409).
 */

const releaseQuerySchema = z.object({
    organizationId: vaultResourceIdSchema,
    orgKeyGeneration: z.coerce.number().int().positive(),
    wrappedKeyHash: z.string().regex(CIPHERTEXT_HASH_PATTERN),
})

export const DELETE = vaultRoute({ name: "vault-org-keys-own", csrf: true }, ({ request, session }) => {
    const params = new URL(request.url).searchParams
    const query = releaseQuerySchema.safeParse({
        organizationId: params.get("organizationId") ?? undefined,
        orgKeyGeneration: params.get("orgKeyGeneration") ?? undefined,
        wrappedKeyHash: params.get("wrappedKeyHash") ?? undefined,
    })
    if (!query.success) throw new ValidationError("Invalid request")
    return releaseOwnMemberKey(session.user, query.data)
})
