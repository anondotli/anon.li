import { getUnlockMaterials } from "@/lib/services/vault/account"
import { vaultRoute } from "@/lib/vault/route"

export const GET = vaultRoute({ name: "unlock-materials" }, ({ session }) => getUnlockMaterials(session.user.id))
