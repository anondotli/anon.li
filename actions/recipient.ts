"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type ActionState, runScopedAction } from "@/lib/api/safe-action"
import { RecipientService } from "@/lib/services/recipient"
import { entityIdInput } from "@/lib/validations/id"

const encryptSubjectInput = entityIdInput.extend({ enabled: z.boolean() })

export async function setDefaultRecipient(recipientId: string): Promise<ActionState> {
    return runScopedAction(
        { schema: entityIdInput, data: { id: recipientId }, rateLimitKey: "recipientOps" },
        async ({ id }, scope) => {
            await RecipientService.setAsDefault(scope, id)
            revalidatePath("/dashboard/alias/recipients")
        },
    )
}

export async function addRecipientAction(email: string): Promise<ActionState> {
    return runScopedAction({ rateLimitKey: "recipientOps" }, async (_, scope) => {
        await RecipientService.addRecipient(scope, email)
        revalidatePath("/dashboard/alias/recipients")
    })
}

export async function deleteRecipientAction(recipientId: string): Promise<ActionState> {
    return runScopedAction(
        { schema: entityIdInput, data: { id: recipientId }, rateLimitKey: "recipientOps" },
        async ({ id }, scope) => {
            await RecipientService.deleteRecipient(scope, id)
            revalidatePath("/dashboard/alias/recipients")
        },
    )
}

export async function resendVerificationAction(recipientId: string): Promise<ActionState> {
    return runScopedAction(
        { schema: entityIdInput, data: { id: recipientId }, rateLimitKey: "emailResend" },
        async ({ id }, scope) => {
            await RecipientService.resendVerification(scope, id)
        },
    )
}

export async function setPgpKeyAction(recipientId: string, publicKey: string, name?: string): Promise<ActionState> {
    return runScopedAction(
        { schema: entityIdInput, data: { id: recipientId }, rateLimitKey: "pgpOps" },
        async ({ id }, scope) => {
            await RecipientService.setPgpKey(scope, id, publicKey, name)
            revalidatePath("/dashboard/alias/recipients")
        },
    )
}

export async function removePgpKeyAction(recipientId: string): Promise<ActionState> {
    return runScopedAction(
        { schema: entityIdInput, data: { id: recipientId }, rateLimitKey: "pgpOps" },
        async ({ id }, scope) => {
            await RecipientService.removePgpKey(scope, id)
            revalidatePath("/dashboard/alias/recipients")
        },
    )
}

export async function setPgpEncryptSubjectAction(recipientId: string, enabled: boolean): Promise<ActionState> {
    return runScopedAction(
        { schema: encryptSubjectInput, data: { id: recipientId, enabled }, rateLimitKey: "pgpOps" },
        async ({ id, enabled }, scope) => {
            await RecipientService.setPgpEncryptSubject(scope, id, enabled)
            revalidatePath("/dashboard/alias/recipients")
        },
    )
}
