"use server"

import { APIError } from "@better-auth/core/error"
import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"

import { sanitizeAuthCallbackUrl } from "@/lib/auth/safe-callback-url"
import { auth as betterAuth } from "@/lib/auth/server"
import { getSession } from "@/lib/auth/session"
import { getAuthUserState } from "@/lib/data/auth"
import { ApiError } from "@/lib/errors"
import { rateLimit } from "@/lib/infra/rate-limit"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { TwoFactorService } from "@/lib/services/two-factor"

const logger = createLogger("TwoFactorActions")

/**
 * These actions intentionally DO NOT use the runSecureAction/runScopedAction
 * wrappers. The wrappers reject when a session has 2FA enabled but not yet
 * verified (requiresTwoFactorChallenge) — which is exactly the state these
 * actions exist to resolve: verifyTwoFactorLogin runs during the login
 * challenge (often with no full session yet), and disable/regenerate run on an
 * enabled-but-unverified session. They also need bespoke per-attempt rate
 * limiting, better-auth error mapping, and custom result shapes. So auth is
 * hand-rolled here by design — but the management actions still go through
 * {@link getTwoFactorActor}, which applies the same signed-in and not-suspended
 * checks as the wrappers.
 */

type TwoFactorActionResult = {
    error?: string
    success?: boolean
}

type TwoFactorSetupResult = TwoFactorActionResult & {
    secret?: string
    qrCodeDataUrl?: string
    backupCodes?: string[]
}

type TwoFactorStatusResult = TwoFactorActionResult & {
    enabled?: boolean
}

type BackupCodesResult = TwoFactorActionResult & {
    backupCodes?: string[]
}

type VerifyTwoFactorResponse = {
    token?: string
}

const TWO_FACTOR_COOKIE_NAMES = ["better-auth.two_factor", "__Secure-better-auth.two_factor"] as const
const SESSION_DATA_COOKIE_NAMES = ["better-auth.session_data", "__Secure-better-auth.session_data"] as const

async function hasPendingTwoFactorCookie(): Promise<boolean> {
    const cookieStore = await cookies()
    return TWO_FACTOR_COOKIE_NAMES.some((name) => Boolean(cookieStore.get(name)?.value))
}

async function clearSessionCacheCookie() {
    const cookieStore = await cookies()
    for (const name of SESSION_DATA_COOKIE_NAMES) {
        cookieStore.delete(name)
    }
}

/**
 * Map a failure to a user-facing message. better-auth API errors and the app's
 * typed client errors carry user-facing text; anything else is logged and
 * replaced with a generic message so internals never reach the browser.
 */
function toUserMessage(error: unknown, fallback: string): string {
    if (error instanceof APIError) {
        // better-auth carries its error code on the response body.
        const code = error.body?.code
        switch (code) {
            case "INVALID_CODE":
                return "Invalid verification code"
            case "TOTP_NOT_ENABLED":
                return "2FA setup not initiated"
            case "INVALID_BACKUP_CODE":
                return "Invalid backup code"
            case "INVALID_TWO_FACTOR_COOKIE":
                return "Session expired. Please sign in again."
            default:
                return error.message || fallback
        }
    }
    if (error instanceof ApiError && error.statusCode < 500) return error.message
    logger.error(fallback, error)
    return fallback
}

type TwoFactorActor = { userId: string; twoFactorEnabled: boolean }

/**
 * The caller of a 2FA management action: signed in and not suspended. The 2FA
 * challenge is deliberately NOT required (see the module comment).
 */
async function getTwoFactorActor(): Promise<TwoFactorActor | { error: string }> {
    const session = await getSession()
    if (!session?.user?.id) return { error: "Not authenticated" }

    const user = await getAuthUserState(session.user.id)
    if (!user) return { error: "Not authenticated" }
    if (user.banned) return { error: "Account suspended" }

    return { userId: session.user.id, twoFactorEnabled: session.user.twoFactorEnabled }
}

const TOO_MANY_ATTEMPTS = "Too many verification attempts. Please wait 15 minutes and try again."

/** Verify a 6-digit TOTP code or, for any other shape, a backup code. Throws on failure. */
async function verifyTotpOrBackupCode(rawCode: string): Promise<void> {
    const code = rawCode.replace(/\s/g, "")
    if (/^\d{6}$/.test(code)) {
        await betterAuth.api.verifyTOTP({ body: { code }, headers: await headers() })
    } else {
        await betterAuth.api.verifyBackupCode({ body: { code }, headers: await headers() })
    }
}

/**
 * Initiates 2FA setup and returns the QR code and backup codes.
 */
export async function initiateTwoFactorSetup(): Promise<TwoFactorSetupResult> {
    const actor = await getTwoFactorActor()
    if ("error" in actor) return actor

    try {
        const result = await TwoFactorService.initiateSetup(actor.userId)
        return { success: true, ...result }
    } catch (error: unknown) {
        return { error: toUserMessage(error, "Failed to initiate 2FA setup") }
    }
}

/**
 * Verifies the TOTP code and enables 2FA via Better Auth's verifyTOTP endpoint.
 */
export async function verifyAndEnableTwoFactor(code: string): Promise<TwoFactorActionResult> {
    const actor = await getTwoFactorActor()
    if ("error" in actor) return actor

    if (await rateLimit("twoFactorVerify", actor.userId)) {
        return { error: TOO_MANY_ATTEMPTS }
    }

    // Setup only accepts TOTP (6 digits)
    const sanitizedCode = code.replace(/\s/g, "").slice(0, 6)
    if (!/^\d{6}$/.test(sanitizedCode)) {
        return { error: "Invalid code format. Enter 6 digits." }
    }

    try {
        if (!actor.twoFactorEnabled) {
            // Our custom setup flow creates the TOTP record before verification.
            // Force it into Better Auth's "pending verification" state so the
            // verifyTOTP endpoint can enable 2FA and flip the flag back to true.
            await prisma.twoFactor.updateMany({
                where: { userId: actor.userId },
                data: { verified: false },
            })
        }

        await betterAuth.api.verifyTOTP({
            body: { code: sanitizedCode },
            headers: await headers(),
        })
        revalidatePath("/dashboard")
        return { success: true }
    } catch (error: unknown) {
        return { error: toUserMessage(error, "Verification failed") }
    }
}

/**
 * Checks if 2FA is enabled for the current user.
 */
export async function getTwoFactorStatus(): Promise<TwoFactorStatusResult> {
    const actor = await getTwoFactorActor()
    if ("error" in actor) return actor

    try {
        const enabled = await TwoFactorService.isEnabled(actor.userId)
        return { success: true, enabled }
    } catch (error: unknown) {
        return { error: toUserMessage(error, "Failed to check 2FA status") }
    }
}

/**
 * Disables 2FA for the current user. Verifies the code via Better Auth first.
 */
export async function disableTwoFactor(code: string): Promise<TwoFactorActionResult> {
    const actor = await getTwoFactorActor()
    if ("error" in actor) return actor

    if (await rateLimit("twoFactorVerify", actor.userId)) {
        return { error: TOO_MANY_ATTEMPTS }
    }

    try {
        await verifyTotpOrBackupCode(code)
        await TwoFactorService.disable(actor.userId)
        revalidatePath("/dashboard")
        return { success: true }
    } catch (error: unknown) {
        return { error: toUserMessage(error, "Verification failed") }
    }
}

/**
 * Regenerates backup codes. Verifies the code via Better Auth first.
 */
export async function regenerateBackupCodes(code: string): Promise<BackupCodesResult> {
    const actor = await getTwoFactorActor()
    if ("error" in actor) return actor

    if (await rateLimit("twoFactorVerify", actor.userId)) {
        return { error: TOO_MANY_ATTEMPTS }
    }

    try {
        await verifyTotpOrBackupCode(code)
        const backupCodes = await TwoFactorService.regenerateBackupCodes(actor.userId)
        return { success: true, backupCodes }
    } catch (error: unknown) {
        return { error: toUserMessage(error, "Verification failed") }
    }
}

/**
 * Verifies a TOTP or backup code server-side and, on success, marks the current
 * session as 2FA-verified.
 *
 * better-auth's verify-totp endpoint validates the code but does NOT update
 * twoFactorVerified on existing sessions (its hook only covers email/password
 * sign-in, not magic link or OAuth). This action both verifies the code and
 * flips the flag in a single server-trusted operation, so callers cannot skip
 * the verification step by invoking a separate "finalize" endpoint.
 *
 * On success it redirects (never returns); every returned result is an error.
 */
export async function verifyTwoFactorLogin(
    code: string,
    mode: "totp" | "backup",
    callbackUrl?: string | null,
): Promise<{ error: string }> {
    const reqHeaders = await headers()
    const existingSession = await betterAuth.api.getSession({ headers: reqHeaders })

    if (existingSession?.session && existingSession.user) {
        const twoFactorEnabled = await TwoFactorService.isEnabled(existingSession.user.id)
        if (!twoFactorEnabled) return { error: "2FA is not enabled" }

        // Step-up re-verification for an already-authenticated session: a tight
        // per-account ceiling. (The verifyTOTP/verifyBackupCode calls below also
        // pass through the global per-IP before-hook in lib/auth/server.ts.)
        if (await rateLimit("twoFactorVerify", existingSession.user.id)) {
            return { error: TOO_MANY_ATTEMPTS }
        }
    } else {
        // Pending login (first factor passed, no full session yet). We require a
        // pending-2FA cookie to be present, but deliberately do NOT key the rate
        // limit on it — an attacker can mint a fresh cookie by re-triggering the
        // challenge, which would reset a cookie-keyed bucket and defeat the
        // brute-force ceiling. The per-IP ceiling is enforced in the global
        // before-hook (lib/auth/server.ts, twoFactorVerifyIp), which fires on the
        // auth.api.verifyTOTP / verifyBackupCode calls below.
        if (!(await hasPendingTwoFactorCookie())) return { error: "Not authenticated" }
    }

    const sanitized = code.replace(/\s/g, "")

    let verification: VerifyTwoFactorResponse
    try {
        if (mode === "totp") {
            const totpCode = sanitized.slice(0, 6)
            if (!/^\d{6}$/.test(totpCode)) {
                return { error: "Invalid code format. Enter 6 digits." }
            }
            verification = (await betterAuth.api.verifyTOTP({
                body: { code: totpCode },
                headers: reqHeaders,
            })) as VerifyTwoFactorResponse
        } else {
            const backupCode = sanitized.slice(0, 17)
            if (!/^[A-Za-z0-9]{5}-[A-Za-z0-9]{11}$/.test(backupCode)) {
                return { error: "Invalid backup code format." }
            }
            verification = (await betterAuth.api.verifyBackupCode({
                body: { code: backupCode },
                headers: reqHeaders,
            })) as VerifyTwoFactorResponse
        }
    } catch (error: unknown) {
        return { error: toUserMessage(error, "Verification failed") }
    }

    const sessionWhere = existingSession?.session
        ? { id: existingSession.session.id }
        : verification.token
          ? { token: verification.token }
          : null

    if (!sessionWhere) return { error: "Verification failed" }

    const updatedSession = await prisma.session.update({
        where: sessionWhere,
        data: { twoFactorVerified: true },
        select: { userId: true },
    })
    await clearSessionCacheCookie()

    const security = await prisma.userSecurity.findUnique({
        where: { userId: updatedSession.userId },
        select: { id: true },
    })
    // Resume where the user was headed (consent screen, invitation, a dashboard
    // page) — sanitized to the same-origin allowlist, never trusted verbatim.
    const destination = sanitizeAuthCallbackUrl(callbackUrl)
    const redirectTo = security
        ? destination
        : callbackUrl
          ? `/setup?callbackUrl=${encodeURIComponent(destination)}`
          : "/setup"

    // Navigate from the server: Next.js renders the destination in this same
    // response with the cookies written above. Returning the URL for the client
    // to assign to window.location instead let those cookie writes re-render
    // /2fa, whose "already verified" redirect raced the client navigation and
    // flashed a broken page before the dashboard loaded.
    redirect(redirectTo)
}
