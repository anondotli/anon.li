import "server-only"

import { verifyJWT } from "better-auth/crypto"
import { z } from "zod"

import { isAnonliMailAddress } from "@/lib/data/domain"

/**
 * Self-service account email change, on top of better-auth's `/change-email`.
 *
 * 1. A signed-in, 2FA-verified, recently authenticated user asks for a new
 *    address. better-auth mails a confirmation link to the CURRENT address
 *    (`user.changeEmail.sendChangeEmailConfirmation`).
 * 2. Clicking it (`/verify-email`, stage "confirm-current") makes better-auth
 *    mail a verification link to the NEW address.
 * 3. Clicking that (`/verify-email`, stage "verify-new") commits the change.
 *
 * Both links are stateless JWTs signed with the auth secret. Gates and
 * re-validation live in `emailChangeBeforeHook` (lib/auth/hooks.ts), the
 * commit guard and follow-up work in `databaseHooks.user.update`
 * (lib/auth/server.ts) and lib/services/account-email.ts.
 */

/** Landing page both email-change links redirect to (app/(auth)/email-change). */
export const EMAIL_CHANGE_PATH = "/email-change"

/**
 * Lifetime of better-auth's email links: account verification and both
 * email-change steps. Wired into `emailVerification.expiresIn`; the emails and
 * landing page state it in words.
 */
export const EMAIL_LINK_TTL_SECONDS = 60 * 60

/** Error codes this app adds to the ones better-auth redirects with. */
export const EMAIL_CHANGE_ERRORS = {
    /** The new address was taken, or became an anon.li address, before the change committed. */
    emailUnavailable: "EMAIL_UNAVAILABLE",
    /** The account was suspended or deleted while the change was pending. */
    accountUnavailable: "ACCOUNT_UNAVAILABLE",
} as const

export type EmailChangeStep = "confirmed" | "complete"

export interface EmailChangeToken {
    /**
     * confirm-current: the link mailed to the current address. verify-new: the
     * link mailed to the new address, which commits the change. unsupported:
     * any other change token (better-auth's legacy one-step flow), never valid here.
     */
    stage: "confirm-current" | "verify-new" | "unsupported"
    userId: string
    currentEmail: string
    newEmail: string
}

const STAGE_BY_REQUEST_TYPE: Readonly<Record<string, EmailChangeToken["stage"]>> = {
    "change-email-confirmation": "confirm-current",
    "change-email-verification": "verify-new",
}

const tokenPayloadSchema = z.object({
    email: z.string().min(1),
    updateTo: z.string().min(1),
    userId: z.string().min(1).optional(),
    requestType: z.string().optional(),
})

/**
 * Decode a better-auth email-verification JWT that carries an email change.
 * Returns null for a missing, forged or expired token, and for an ordinary
 * account-verification token (no `updateTo`).
 */
export async function readEmailChangeToken(token: unknown, secret: string): Promise<EmailChangeToken | null> {
    if (typeof token !== "string" || token.length === 0) return null
    const payload = await verifyJWT<unknown>(token, secret)
    const parsed = tokenPayloadSchema.safeParse(payload)
    if (!parsed.success) return null

    const { email, updateTo, userId, requestType } = parsed.data
    // better-auth binds both two-step stages to a user id; a token without one
    // (or with another request type) belongs to a flow this app doesn't allow.
    const stage = (userId && requestType && STAGE_BY_REQUEST_TYPE[requestType]) || "unsupported"
    return { stage, userId: userId ?? "", currentEmail: email.toLowerCase(), newEmail: updateTo.toLowerCase() }
}

/** The landing-page path for a step or an error code. */
export function emailChangeLandingPath(params: { step?: EmailChangeStep; error?: string }): string {
    const search = new URLSearchParams()
    if (params.step) search.set("step", params.step)
    if (params.error) search.set("error", params.error)
    const query = search.toString()
    return query ? `${EMAIL_CHANGE_PATH}?${query}` : EMAIL_CHANGE_PATH
}

/**
 * Point a better-auth email-change link at our landing page. The callback is
 * fixed server-side for both steps (whatever the client asked for), so the page
 * always knows which step a successful click completed.
 */
export function emailChangeLink(url: string, step: EmailChangeStep): string {
    const link = new URL(url)
    link.searchParams.set("callbackURL", emailChangeLandingPath({ step }))
    return link.toString()
}

const MAX_EMAIL_LENGTH = 254
const newEmailSchema = z.email("Enter a valid email address").max(MAX_EMAIL_LENGTH, "That email address is too long")

/**
 * Why `newEmail` can't become an account email, or null when it can. Checked
 * when the change is requested and again when it commits. Whether another
 * account already uses the address is deliberately NOT reported at request
 * time: better-auth answers that case like a success, so the endpoint can't be
 * used to discover who has an anon.li account.
 */
export async function validateNewAccountEmail(newEmail: unknown): Promise<string | null> {
    const parsed = newEmailSchema.safeParse(typeof newEmail === "string" ? newEmail.trim() : newEmail)
    if (!parsed.success) return parsed.error.issues[0]?.message ?? "Enter a valid email address"
    if (await isAnonliMailAddress(parsed.data)) {
        return "Use an inbox outside anon.li. Aliases and domains that receive mail through anon.li can't be your account email."
    }
    return null
}
