import { z } from "zod"

import { ValidationError } from "@/lib/errors"
import { getMemberOwnerKey, listMemberOwnerKeys, storePersonalOwnerKey } from "@/lib/services/vault/owner-keys"
import { vaultRoute } from "@/lib/vault/route"
import {
    vaultGenerationSchema,
    vaultIdSchema,
    vaultResourceIdSchema,
    wrappedFormKeySchema,
} from "@/lib/vault/validation"

const storeFormKeySchema = z
    .object({
        formId: vaultResourceIdSchema,
        wrappedKey: wrappedFormKeySchema,
        vaultId: vaultIdSchema,
        vaultGeneration: vaultGenerationSchema,
    })
    .strict()

/** One form owner key (?formId=) or every form key the caller can read. */
export const GET = vaultRoute(
    { name: "form-keys", rateLimitKey: "vaultFormKeysRead" },
    async ({ request, session }) => {
        const formId = new URL(request.url).searchParams.get("formId")
        if (formId === null) return listMemberOwnerKeys("form", session.user)
        if (!vaultResourceIdSchema.safeParse(formId).success) throw new ValidationError("Invalid formId")
        return getMemberOwnerKey("form", session.user, formId)
    },
)

export const POST = vaultRoute({ name: "form-keys", csrf: true, body: storeFormKeySchema }, ({ session, body }) =>
    storePersonalOwnerKey("form", session.user.id, {
        resourceId: body.formId,
        wrappedKey: body.wrappedKey,
        vaultId: body.vaultId,
        vaultGeneration: body.vaultGeneration,
    }),
)
