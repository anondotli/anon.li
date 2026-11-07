"use server"

import { ApiError } from "@/lib/api-error-utils"
import { createLogger } from "@/lib/logger"
import { RECIPIENT_TOKEN_EXPIRED, RecipientService } from "@/lib/services/recipient"
import { getTurnstileError } from "@/lib/turnstile"

const logger = createLogger("RecipientVerification")

// Unauthenticated by design: this backs the public recipient-verification email
// link (token + Turnstile), so it cannot use the session-based safe-action
// wrappers. The token itself is the credential.

export type RecipientVerificationResult =
    | { status: "already-verified"; email: string }
    | { status: "success"; email: string }
    | { status: "error"; message: string; isExpired: boolean }

export async function verifyRecipientByTokenAction(
    token: string,
    turnstileToken?: string,
): Promise<RecipientVerificationResult> {
    if (!token) {
        return { status: "error", message: "This verification link is invalid or missing.", isExpired: false }
    }

    const turnstileError = await getTurnstileError(turnstileToken)
    if (turnstileError) {
        return { status: "error", message: turnstileError, isExpired: false }
    }

    try {
        const verifyResult = await RecipientService.verifyByToken(token)

        if (verifyResult.alreadyVerified) {
            return { status: "already-verified", email: verifyResult.recipient.email }
        }

        return { status: "success", email: verifyResult.recipient.email }
    } catch (error) {
        if (error instanceof ApiError && error.statusCode < 500) {
            return { status: "error", message: error.message, isExpired: error.code === RECIPIENT_TOKEN_EXPIRED }
        }
        logger.error("Recipient verification failed", error)
        return { status: "error", message: "Verification failed. Please try again.", isExpired: false }
    }
}
