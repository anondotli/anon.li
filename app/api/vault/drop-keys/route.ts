import { ValidationError } from "@/lib/errors"
import { getMemberOwnerKey, listMemberOwnerKeys } from "@/lib/services/vault/owner-keys"
import { vaultRoute } from "@/lib/vault/route"
import { vaultResourceIdSchema } from "@/lib/vault/validation"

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
