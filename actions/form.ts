"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionState, runScopedAction } from "@/lib/api/safe-action"
import { getUserUploadBanFlags } from "@/lib/data/user"
import { evaluateBan } from "@/lib/data/user-bans"
import { ConflictError, ForbiddenError, ValidationError, type UpgradeRequiredDetails } from "@/lib/errors"
import { createLogger } from "@/lib/logger"
import { FormService } from "@/lib/services/form/service"
import { assertWrappedForScope } from "@/lib/services/vault/owner-keys"
import { createFormSchema, updateFormSchema, FormId, SubmissionId } from "@/lib/validations/form"
import { FormOwnerKeyConflictError } from "@/lib/vault/form-owner-keys"
import { assertVaultIdentity } from "@/lib/vault/identity"
import { orgKeyFields, vaultGenerationSchema, vaultIdSchema, wrappedFormKeySchema } from "@/lib/vault/validation"

const logger = createLogger("FormActions")

// ============================================================================
// Schemas
// ============================================================================

const createFormActionSchema = createFormSchema.and(
    z.object({
        vaultId: vaultIdSchema,
        vaultGeneration: vaultGenerationSchema,
        wrappedPrivateKey: wrappedFormKeySchema,
        // Org-context forms: the wrappedPrivateKey is wrapped to this org vault key.
        // The trusted scope (not these fields) decides org-ownership.
        ...orgKeyFields,
    }),
)

const updateFormActionSchema = updateFormSchema

// ============================================================================
// Response types
// ============================================================================

export type CreateFormActionResult = {
    error?: string
    code?: string
    upgrade?: UpgradeRequiredDetails
    formId?: string
}

// ============================================================================
// Actions
// ============================================================================

async function canCreateForm(userId: string): Promise<{ allowed: true } | { allowed: false; error: string }> {
    const user = await getUserUploadBanFlags(userId)
    if (!user) return { allowed: false, error: "Unauthorized" }
    const ban = evaluateBan(user, "upload")
    if (ban) return { allowed: false, error: ban.reason }
    return { allowed: true }
}

export async function createFormAction(input: z.input<typeof createFormActionSchema>): Promise<CreateFormActionResult> {
    const result = await runScopedAction(
        { schema: createFormActionSchema, data: input, rateLimitKey: "formCreate" },
        async (validated, scope): Promise<{ formId: string }> => {
            const userId = scope.userId
            const { vaultId, orgKeyOrganizationId, ...formInput } = validated
            assertWrappedForScope(scope, orgKeyOrganizationId)

            const permission = await canCreateForm(userId)
            if (!permission.allowed) throw new ForbiddenError(permission.error)

            if (scope.organizationId) {
                // Org form: the owner key is wrapped to the shared org vault key,
                // so there is no personal vault identity to assert. Require the
                // org key generation the client wrapped with.
                if (!formInput.orgKeyGeneration) {
                    throw new ValidationError("Missing team key generation for an organization form")
                }
            } else {
                await assertVaultIdentity(userId, vaultId, formInput.vaultGeneration)
            }

            try {
                const form = await FormService.createForm(scope, formInput)
                revalidatePath("/dashboard/form")
                return { formId: form.id }
            } catch (err) {
                if (err instanceof FormOwnerKeyConflictError) {
                    logger.warn("Form owner key conflict during creation", { userId })
                    throw new ConflictError("Unable to persist form key")
                }
                throw err
            }
        },
    )

    if (result.error) return { error: result.error, code: result.code, upgrade: result.upgrade }
    return result.data ?? { error: "Failed to create form" }
}

const updateFormPayloadSchema = z.object({
    id: FormId,
    payload: updateFormActionSchema,
})

export async function updateFormAction(
    formId: string,
    input: z.infer<typeof updateFormActionSchema>,
): Promise<ActionState<{ id: string }>> {
    return runScopedAction(
        { schema: updateFormPayloadSchema, data: { id: formId, payload: input }, rateLimitKey: "formOps" },
        async (validated, scope) => {
            const updated = await FormService.updateForm(validated.id, scope, validated.payload)
            revalidatePath("/dashboard/form")
            revalidatePath(`/dashboard/form/${validated.id}`)
            return { id: updated.id }
        },
    )
}

const formIdActionSchema = z.object({ id: FormId })
const submissionIdActionSchema = z.object({ id: SubmissionId })

export async function toggleFormAction(formId: string): Promise<ActionState<{ disabled: boolean }>> {
    return runScopedAction(
        { schema: formIdActionSchema, data: { id: formId }, rateLimitKey: "formOps" },
        async (validated, scope) => {
            const disabled = await FormService.toggleForm(validated.id, scope)
            revalidatePath("/dashboard/form")
            revalidatePath(`/dashboard/form/${validated.id}`)
            return { disabled }
        },
    )
}

export async function deleteFormAction(formId: string): Promise<ActionState> {
    return runScopedAction(
        { schema: formIdActionSchema, data: { id: formId }, rateLimitKey: "formOps" },
        async (validated, scope) => {
            await FormService.deleteForm(validated.id, scope)
            revalidatePath("/dashboard/form")
        },
    )
}

export async function deleteSubmissionAction(submissionId: string): Promise<ActionState> {
    return runScopedAction(
        { schema: submissionIdActionSchema, data: { id: submissionId }, rateLimitKey: "formOps" },
        async (validated, scope) => {
            await FormService.deleteSubmission(validated.id, scope)
            revalidatePath("/dashboard/form")
        },
    )
}
