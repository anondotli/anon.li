"use server"

import { headers } from "next/headers"
import { z } from "zod"

import { runSecureAction, type ActionState } from "@/lib/api/safe-action"
import { EMAIL_CHANGE_PATH } from "@/lib/auth/email-change"
import { auth } from "@/lib/auth/server"
import {
    ForbiddenError,
    RateLimitError,
    ServiceUnavailableError,
    UnauthorizedError,
    ValidationError,
    type ApiError,
} from "@/lib/errors"
import { createLogger } from "@/lib/logger"
import { rememberForwardingChoice } from "@/lib/services/account-email"

const logger = createLogger("AccountEmailAction")

const requestEmailChangeSchema = z.object({
    newEmail: z
        .string({ error: "Enter your new email address" })
        .trim()
        .toLowerCase()
        .pipe(z.email("Enter a valid email address").max(254, "That email address is too long")),
    moveForwarding: z.boolean(),
})

export type RequestEmailChangeInput = z.input<typeof requestEmailChangeSchema>

interface AuthEndpointError {
    statusCode: number
    body?: { code?: unknown; message?: unknown }
}

function isAuthEndpointError(error: unknown): error is AuthEndpointError {
    return typeof error === "object" && error !== null && typeof (error as AuthEndpointError).statusCode === "number"
}

/**
 * Translate a better-auth `/change-email` rejection into the app's typed
 * errors. The gate in lib/auth/hooks.ts writes user-facing messages, so 4xx
 * messages pass through with their code (the UI keys off SESSION_NOT_FRESH).
 */
function toActionError(error: unknown): ApiError {
    if (!isAuthEndpointError(error)) {
        // Not an auth rejection: in production, a failed confirmation email.
        logger.error("Email change request failed", error)
        return new ServiceUnavailableError(
            "We couldn't send the confirmation email. Please try again in a few minutes.",
            "EMAIL_CHANGE_UNAVAILABLE",
        )
    }
    const code = typeof error.body?.code === "string" ? error.body.code : undefined
    const message = typeof error.body?.message === "string" ? error.body.message : undefined
    switch (error.statusCode) {
        case 400:
            return new ValidationError(message ?? "That email address can't be used.", code)
        case 401:
            return new UnauthorizedError("Your session has ended. Sign in again to continue.", code)
        case 403:
            return new ForbiddenError(message ?? "You can't change your email address right now.", code)
        case 429:
            return new RateLimitError("Too many email change requests. Please try again later.", code)
        default:
            if (error.statusCode < 500) return new ValidationError(message ?? "That email address can't be used.", code)
            logger.error("Email change request failed", error)
            return new ServiceUnavailableError(
                "Email changes are temporarily unavailable. Please try again shortly.",
                code ?? "EMAIL_CHANGE_UNAVAILABLE",
            )
    }
}

/**
 * Start a self-service email change: better-auth mails a confirmation link to
 * the CURRENT address. The 2FA, freshness, verified-email and address checks
 * and the rate limits run in better-auth's before-hook, so they also guard a
 * direct POST to /api/auth/change-email.
 */
export async function requestEmailChangeAction(
    input: RequestEmailChangeInput,
): Promise<ActionState<{ confirmationSentTo: string }>> {
    return runSecureAction({ schema: requestEmailChangeSchema, data: input }, async (data, userId, { session }) => {
        const currentEmail = session.user.email?.toLowerCase()
        if (!currentEmail) throw new UnauthorizedError("Your session has ended. Sign in again to continue.")
        if (data.newEmail === currentEmail) {
            throw new ValidationError("That's already your account email.", "EMAIL_UNCHANGED")
        }

        // Stored before any email goes out: a choice that can't be stored must
        // not turn into links that would silently ignore it.
        try {
            await rememberForwardingChoice(userId, data.newEmail, data.moveForwarding)
        } catch (error) {
            logger.error("Failed to store email change forwarding choice", error)
            throw new ServiceUnavailableError(
                "Email changes are temporarily unavailable. Please try again shortly.",
                "EMAIL_CHANGE_UNAVAILABLE",
            )
        }

        try {
            await auth.api.changeEmail({
                body: { newEmail: data.newEmail, callbackURL: EMAIL_CHANGE_PATH },
                headers: await headers(),
            })
        } catch (error) {
            throw toActionError(error)
        }

        return { confirmationSentTo: currentEmail }
    })
}
