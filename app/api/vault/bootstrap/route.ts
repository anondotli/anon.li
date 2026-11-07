import { z } from "zod"

import { requestIdFrom } from "@/lib/api/request-id"
import { apiError, apiSuccess, ErrorCodes, withNoStore } from "@/lib/api/response"
import { getClientIp, rateLimit } from "@/lib/infra/rate-limit"
import { getBootstrapSalt } from "@/lib/services/vault/account"
import { logVaultError, logVaultWarn } from "@/lib/vault/api"
import { normalizeEmail } from "@/lib/vault/server"

const bootstrapSchema = z.object({
    email: z.email(),
})
const ROUTE_NAME = "bootstrap"

export async function POST(request: Request) {
    const requestId = requestIdFrom(request)
    try {
        const clientIp = await getClientIp()
        const ipRateLimited = await rateLimit("vaultBootstrap", clientIp)
        if (ipRateLimited) {
            logVaultWarn(ROUTE_NAME, "Vault bootstrap rate limited", { requestId, data: { clientIp } })
            return withNoStore(ipRateLimited)
        }

        const body = await request.json().catch(() => null)
        const validation = bootstrapSchema.safeParse(body)

        if (!validation.success) {
            logVaultWarn(ROUTE_NAME, "Invalid vault bootstrap payload", { requestId })
            return withNoStore(apiError("Invalid email address", ErrorCodes.VALIDATION_ERROR, requestId, 400))
        }

        const email = normalizeEmail(validation.data.email)
        const emailRateLimited = await rateLimit("vaultBootstrap", `email:${email}`)
        if (emailRateLimited) {
            logVaultWarn(ROUTE_NAME, "Vault bootstrap rate limited per email", { requestId })
            return withNoStore(emailRateLimited)
        }

        // CSRF-exempt: a read-only, public salt lookup. Unknown emails get a
        // deterministic fake salt so the endpoint can't enumerate accounts.
        return withNoStore(apiSuccess(await getBootstrapSalt(email), requestId))
    } catch (error) {
        logVaultError(ROUTE_NAME, "Vault bootstrap failed", error, { requestId })
        return withNoStore(apiError("Internal server error", ErrorCodes.INTERNAL_ERROR, requestId, 500))
    }
}
