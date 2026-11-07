import { z } from "zod"

import { ValidationError } from "@/lib/errors"
import { getMemberOwnerKey, listMemberOwnerKeys, storePersonalOwnerKey } from "@/lib/services/vault/owner-keys"
import { vaultRoute } from "@/lib/vault/route"
import {
    vaultGenerationSchema,
    vaultIdSchema,
    vaultResourceIdSchema,
    wrappedDropKeySchema,
} from "@/lib/vault/validation"

const storeDropKeySchema = z
    .object({
        dropId: vaultResourceIdSchema,
        wrappedKey: wrappedDropKeySchema,
        vaultId: vaultIdSchema,
        vaultGeneration: vaultGenerationSchema,
    })
    .strict()

/** One drop owner key (?dropId=) or every drop key the caller can read. */
export const GET = vaultRoute(
    { name: "drop-keys", rateLimitKey: "vaultDropKeysRead" },
    async ({ request, session }) => {
        const dropId = new URL(request.url).searchParams.get("dropId")
        if (dropId === null) return listMemberOwnerKeys("drop", session.user)
        if (!vaultResourceIdSchema.safeParse(dropId).success) throw new ValidationError("Invalid dropId")
        return getMemberOwnerKey("drop", session.user, dropId)
    },
)

export const POST = vaultRoute(
    { name: "drop-keys", csrf: true, body: storeDropKeySchema },
    ({ request, session, body }) =>
        storePersonalOwnerKey(
            "drop",
            session.user.id,
            {
                resourceId: body.dropId,
                wrappedKey: body.wrappedKey,
                vaultId: body.vaultId,
                vaultGeneration: body.vaultGeneration,
            },
            // Vault migration re-wraps every key; a drop deleted meanwhile is skipped.
            { skipMissingResource: new URL(request.url).searchParams.get("migration") === "1" },
        ),
)
