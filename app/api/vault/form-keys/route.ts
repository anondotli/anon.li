import { ValidationError } from "@/lib/errors"
import { getMemberOwnerKey, listMemberOwnerKeys } from "@/lib/services/vault/owner-keys"
import { vaultRoute } from "@/lib/vault/route"
import { vaultResourceIdSchema } from "@/lib/vault/validation"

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
