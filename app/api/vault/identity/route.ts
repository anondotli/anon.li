import { z } from "zod"

import { getIdentityKeys, publishIdentityKeys } from "@/lib/services/vault/account"
import { vaultRoute } from "@/lib/vault/route"
import {
    identityPublicKeySchema,
    vaultGenerationSchema,
    vaultIdSchema,
    wrappedIdentityPrivateKeySchema,
} from "@/lib/vault/validation"

/**
 * User identity keypair for org shared-E2EE (docs/architecture/org-e2ee.md).
 *
 * POST publishes the caller's own identity keypair (public key plaintext +
 * private key wrapped to their vault key), bound to the current vault identity.
 * GET returns the caller's own stored material so the client can recover the
 * private key after unlock. The server only stores/serves ciphertext + the
 * public key — never a plaintext private key. Cross-member public-key fetch (for
 * an admin granting the org key) is a separate, org-scoped endpoint added with
 * the grant flow.
 */

const publishIdentitySchema = z
    .object({
        identityPublicKey: identityPublicKeySchema,
        wrappedIdentityPrivateKey: wrappedIdentityPrivateKeySchema,
        vaultId: vaultIdSchema,
        vaultGeneration: vaultGenerationSchema,
    })
    .strict()

export const GET = vaultRoute({ name: "vault-identity", rateLimitKey: "vaultAutoRead" }, ({ session }) =>
    getIdentityKeys(session.user.id),
)

export const POST = vaultRoute(
    { name: "vault-identity", csrf: true, body: publishIdentitySchema },
    ({ session, body }) => publishIdentityKeys(session.user.id, body),
)
