import { z } from "zod"

import { apiError, apiSuccess, ErrorCodes, generateRequestId, withNoStore } from "@/lib/api-response"
import { prisma } from "@/lib/prisma"
import { logVaultError, logVaultWarn } from "@/lib/vault/api"
import { FormOwnerKeyConflictError, persistOwnedFormKey } from "@/lib/vault/form-owner-keys"
import { enforceVaultRequestGuards } from "@/lib/vault/http"
import { assertOrgVaultAccess, getMemberOrgIds, isOrgMember } from "@/lib/vault/org-access"
import { getVaultSession } from "@/lib/vault/server"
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
const ROUTE_NAME = "form-keys"

export async function GET(request: Request) {
    const requestId = generateRequestId()
    try {
        const session = await getVaultSession()

        if (!session) {
            logVaultWarn(ROUTE_NAME, "Unauthorized form key lookup", { requestId })
            return withNoStore(apiError("Unauthorized", ErrorCodes.UNAUTHORIZED, requestId, 401))
        }

        const blocked = await enforceVaultRequestGuards({
            request,
            requestId,
            identifier: session.user.id,
            route: ROUTE_NAME,
            rateLimitKey: "vaultFormKeysRead",
        })
        if (blocked) return blocked

        const url = new URL(request.url)
        const formId = url.searchParams.get("formId")

        if (formId) {
            if (!vaultResourceIdSchema.safeParse(formId).success) {
                return withNoStore(apiError("Invalid formId", ErrorCodes.VALIDATION_ERROR, requestId, 400))
            }
            const formKey = await prisma.formOwnerKey.findUnique({
                where: { formId },
                select: {
                    userId: true,
                    formId: true,
                    wrappedKey: true,
                    vaultGeneration: true,
                    organizationId: true,
                    orgKeyGeneration: true,
                },
            })

            // Personal keys: only the owning user. Org keys (wrapped to the org
            // vault key): any member of that org.
            const canRead = formKey
                ? formKey.organizationId
                    ? await isOrgMember(session.user.id, formKey.organizationId)
                    : formKey.userId === session.user.id
                : false

            if (!formKey || !canRead) {
                logVaultWarn(ROUTE_NAME, "Form key not found for user", {
                    requestId,
                    userId: session.user.id,
                    data: { formId },
                })
                return withNoStore(apiError("Form key not found", ErrorCodes.NOT_FOUND, requestId, 404))
            }

            if (formKey.organizationId) {
                const policyBlocked = await assertOrgVaultAccess({
                    user: session.user,
                    organizationId: formKey.organizationId,
                    requestId,
                })
                if (policyBlocked) return policyBlocked
            }

            return withNoStore(
                apiSuccess(
                    {
                        formId: formKey.formId,
                        wrappedKey: formKey.wrappedKey,
                        vaultGeneration: formKey.vaultGeneration,
                        organizationId: formKey.organizationId,
                        orgKeyGeneration: formKey.orgKeyGeneration,
                    },
                    requestId,
                ),
            )
        }

        // List: personal keys plus every org key for orgs the user belongs to.
        // Orgs that enforce 2FA are left out for members without it.
        const orgIds = await getMemberOrgIds(session.user.id, { twoFactorEnabled: session.user.twoFactorEnabled })
        const formKeys = await prisma.formOwnerKey.findMany({
            where: {
                OR: [
                    { userId: session.user.id, organizationId: null },
                    ...(orgIds.length ? [{ organizationId: { in: orgIds } }] : []),
                ],
            },
            orderBy: { updatedAt: "desc" },
            select: {
                formId: true,
                wrappedKey: true,
                vaultGeneration: true,
                organizationId: true,
                orgKeyGeneration: true,
            },
        })

        return withNoStore(apiSuccess(formKeys, requestId))
    } catch (error) {
        logVaultError(ROUTE_NAME, "Form key lookup failed", error, { requestId })
        return withNoStore(apiError("Internal server error", ErrorCodes.INTERNAL_ERROR, requestId, 500))
    }
}

export async function POST(request: Request) {
    const requestId = generateRequestId()
    try {
        const session = await getVaultSession()

        if (!session) {
            logVaultWarn(ROUTE_NAME, "Unauthorized form key store attempt", { requestId })
            return withNoStore(apiError("Unauthorized", ErrorCodes.UNAUTHORIZED, requestId, 401))
        }

        const blocked = await enforceVaultRequestGuards({
            request,
            requestId,
            identifier: session.user.id,
            route: ROUTE_NAME,
            csrf: true,
        })
        if (blocked) return blocked

        const body = await request.json().catch(() => null)
        const validation = storeFormKeySchema.safeParse(body)

        if (!validation.success) {
            logVaultWarn(ROUTE_NAME, "Invalid form key payload", {
                requestId,
                userId: session.user.id,
            })
            return withNoStore(apiError("Invalid request body", ErrorCodes.VALIDATION_ERROR, requestId, 400))
        }

        const [security, form] = await Promise.all([
            prisma.userSecurity.findUnique({
                where: { userId: session.user.id },
                select: { id: true, vaultGeneration: true },
            }),
            prisma.form.findFirst({
                where: {
                    id: validation.data.formId,
                    userId: session.user.id,
                    organizationId: null,
                },
                select: { id: true },
            }),
        ])

        if (!security) {
            logVaultWarn(ROUTE_NAME, "Form key store attempted without configured vault security", {
                requestId,
                userId: session.user.id,
            })
            return withNoStore(apiError("Vault security is not configured", ErrorCodes.NOT_FOUND, requestId, 404))
        }

        if (!form) {
            logVaultWarn(ROUTE_NAME, "Form key store attempted for missing or unauthorized form", {
                requestId,
                userId: session.user.id,
                data: { formId: validation.data.formId },
            })
            return withNoStore(apiError("Form not found", ErrorCodes.NOT_FOUND, requestId, 404))
        }

        if (validation.data.vaultId !== security.id) {
            return withNoStore(apiError("Vault identity mismatch", ErrorCodes.CONFLICT, requestId, 409))
        }

        if (validation.data.vaultGeneration !== security.vaultGeneration) {
            return withNoStore(apiError("Vault generation mismatch", ErrorCodes.CONFLICT, requestId, 409))
        }

        try {
            await persistOwnedFormKey(
                prisma,
                session.user.id,
                validation.data.formId,
                validation.data.wrappedKey,
                validation.data.vaultGeneration,
            )
        } catch (error) {
            if (error instanceof FormOwnerKeyConflictError) {
                return withNoStore(apiError("Form key not found", ErrorCodes.NOT_FOUND, requestId, 404))
            }
            throw error
        }

        return withNoStore(
            apiSuccess(
                {
                    formId: validation.data.formId,
                    vaultGeneration: validation.data.vaultGeneration,
                },
                requestId,
            ),
        )
    } catch (error) {
        logVaultError(ROUTE_NAME, "Form key store failed", error, { requestId })
        return withNoStore(apiError("Internal server error", ErrorCodes.INTERNAL_ERROR, requestId, 500))
    }
}
