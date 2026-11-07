import { apiError, apiSuccess, ErrorCodes, generateRequestId, withNoStore } from "@/lib/api-response"
import { prisma } from "@/lib/prisma"
import { logVaultError, logVaultWarn } from "@/lib/vault/api"
import { enforceVaultRequestGuards } from "@/lib/vault/http"
import { getVaultSession } from "@/lib/vault/server"

const ROUTE_NAME = "unlock-materials"

export async function GET() {
    const requestId = generateRequestId()
    try {
        const session = await getVaultSession({ require2FA: true })

        if (!session) {
            logVaultWarn(ROUTE_NAME, "Unauthorized unlock materials request", { requestId })
            return withNoStore(apiError("Unauthorized", ErrorCodes.UNAUTHORIZED, requestId, 401))
        }

        const blocked = await enforceVaultRequestGuards({
            requestId,
            identifier: session.user.id,
            route: ROUTE_NAME,
        })
        if (blocked) return blocked

        const security = await prisma.userSecurity.findUnique({
            where: { userId: session.user.id },
            select: {
                id: true,
                authSalt: true,
                vaultSalt: true,
                passwordWrappedVaultKey: true,
                vaultGeneration: true,
                kdfVersion: true,
            },
        })

        if (!security) {
            logVaultWarn(ROUTE_NAME, "Unlock materials requested before vault setup", {
                requestId,
                userId: session.user.id,
            })
            return withNoStore(apiError("Vault security is not configured", ErrorCodes.NOT_FOUND, requestId, 404))
        }

        return withNoStore(
            apiSuccess(
                {
                    vaultId: security.id,
                    authSalt: security.authSalt,
                    vaultSalt: security.vaultSalt,
                    passwordWrappedVaultKey: security.passwordWrappedVaultKey,
                    vaultGeneration: security.vaultGeneration,
                    kdfVersion: security.kdfVersion,
                },
                requestId,
            ),
        )
    } catch (error) {
        logVaultError(ROUTE_NAME, "Unlock materials request failed", error, { requestId })
        return withNoStore(apiError("Internal server error", ErrorCodes.INTERNAL_ERROR, requestId, 500))
    }
}
