import "server-only"

import React from "react"
import { Resend, type CreateEmailResponseSuccess } from "resend"

import { env } from "@/lib/env"
import { createLogger } from "@/lib/logger"
import { publicEnv } from "@/lib/public-env"
import { sanitizeDomain } from "@/lib/validations/domain"

import { emailFrom, mailboxAddress } from "./from"
import { sanitizeEmailSubject, sanitizeEmailUserContent } from "./sanitize"
import { unsubscribeUrl as buildUnsubscribeUrl } from "./unsubscribe"

/**
 * Every outgoing email goes through {@link deliver}: one Resend client, one
 * failure path (logged once, returned as `{ success: false, error }`), and the
 * template module loaded lazily so React Email only enters the server bundles
 * that send that email. Senders that must surface failures to their caller
 * (auth links in production, invitations, recipient shares) rethrow.
 */

const logger = createLogger("Email")

type SendResult = { success: true; data: CreateEmailResponseSuccess | null } | { success: false; error: unknown }

interface OutgoingEmail {
    to: string
    subject: string
    /** Builds the React Email element; template modules are imported inside it. */
    render: () => Promise<React.ReactElement>
    /** Plain-text alternative for clients that don't render HTML. */
    text?: string
    from?: string
    headers?: Record<string, string>
    /** Resend deduplicates sends with the same key (retries, replays). */
    idempotencyKey?: string
}

/** Sign-in and webhooks wait for the send, so it must end well before the proxy gives up. */
const SEND_TIMEOUT_MS = 15_000

let resendClient: Resend | null = null

function getResendClient(): Resend {
    if (!resendClient) {
        const apiKey = env.AUTH_RESEND_KEY
        if (!apiKey) throw new Error("AUTH_RESEND_KEY environment variable is not set")
        resendClient = new Resend(apiKey)
    }
    return resendClient
}

async function deliver(label: string, email: OutgoingEmail): Promise<SendResult> {
    try {
        const { data, error } = await getResendClient().emails.send(
            {
                from: email.from ?? emailFrom(),
                to: email.to,
                subject: email.subject,
                react: await email.render(),
                ...(email.text !== undefined && { text: email.text }),
                ...(email.headers && { headers: email.headers }),
            },
            {
                // The email may still arrive after a timeout; retries rely on the key.
                signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
                ...(email.idempotencyKey && { idempotencyKey: email.idempotencyKey }),
            },
        )
        // Resend reports API failures in the result, not by throwing.
        if (error) {
            logger.error(`Failed to send ${label} email`, error)
            return { success: false, error }
        }
        return { success: true, data }
    } catch (error) {
        logger.error(`Failed to send ${label} email`, error)
        return { success: false, error }
    }
}

/** For senders whose callers must handle a failed send. */
function orThrow(result: SendResult): SendResult & { success: true } {
    if (!result.success) throw result.error
    return result
}

/** RFC 8058 one-click unsubscribe; Gmail and Yahoo show a native button. */
function unsubscribeHeaders(userId: string) {
    return {
        "List-Unsubscribe": `<${buildUnsubscribeUrl(userId)}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
}

/**
 * Outside production, log sign-in/verification/reset links so a local setup
 * can authenticate even when email delivery isn't configured.
 */
function logDevAuthLink(kind: string, email: string, url: string) {
    if (process.env.NODE_ENV === "production") return
    // Deliberately bypasses lib/logger: its redaction masks the token and the
    // address, which would make the link useless. Never reached in production.
    process.stdout.write(`[dev] ${kind} link for ${email}: ${url}\n`)
}

const longDate = (date: Date) => date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })

// ─── Account and authentication ────────────────────────────────────────────

export function sendWelcomeEmail(email: string, userId: string) {
    return deliver("welcome", {
        to: email,
        subject: "Welcome to anon.li — your privacy toolkit is ready",
        render: async () => React.createElement((await import("./templates/welcome")).WelcomeEmail),
        // Sent from either the create hook or the verification hook; the key
        // collapses any overlap (e.g. a double-clicked verify link).
        idempotencyKey: `welcome/${userId}`,
    })
}

export function sendAccountVerificationEmail(email: string, url: string) {
    logDevAuthLink("Email verification", email, url)
    return deliver("account verification", {
        to: email,
        subject: "Verify your anon.li email address",
        text: `Verify your email address to finish setting up your anon.li account.\n\n${url}\n\nIf you didn't create this account, you can ignore this email.`,
        render: async () =>
            React.createElement((await import("./templates/account-verification")).AccountVerificationEmail, { url }),
    })
}

export function sendPasswordResetEmail(email: string, url: string) {
    logDevAuthLink("Password reset", email, url)
    return deliver("password reset", {
        to: email,
        subject: "Reset your anon.li password",
        text: `Reset your anon.li password using the secure link below:\n\n${url}\n\nResetting your password makes previously encrypted vault data permanently inaccessible. After signing back in, you will need to create a new vault.\n\nIf you didn't request this, you can ignore this email.`,
        render: async () =>
            React.createElement((await import("./templates/password-reset")).PasswordResetEmail, { url }),
    })
}

/**
 * Email change, step 1: ask the CURRENT address to approve the change. Throws
 * in production when delivery fails, so the request reports an error instead
 * of a confirmation that never arrives.
 */
export async function sendEmailChangeConfirmationEmail(currentEmail: string, newEmail: string, url: string) {
    logDevAuthLink("Email change confirmation", currentEmail, url)
    // Defanged so mail clients don't turn the requested address into a link.
    const displayNewEmail = sanitizeEmailUserContent(newEmail, 254)
    const result = await deliver("email change confirmation", {
        to: currentEmail,
        subject: "Confirm your anon.li email change",
        text: `Someone signed in to your anon.li account asked to change its email address to:\n${displayNewEmail}\n\nConfirm the change (the link expires in 1 hour):\n${url}\n\nAfter you confirm, we'll email the new address a link to finish. Until then, nothing changes.\n\nDidn't ask for this? Don't open the link. Someone may be signed in to your account: change your password and sign out other sessions in your anon.li settings.`,
        render: async () =>
            React.createElement((await import("./templates/email-change-confirmation")).EmailChangeConfirmationEmail, {
                url,
                newEmail: displayNewEmail,
            }),
    })
    return process.env.NODE_ENV === "production" ? orThrow(result) : result
}

/** Email change, step 2: the NEW address confirms, which commits the change. Throws like step 1. */
export async function sendEmailChangeVerificationEmail(newEmail: string, url: string) {
    logDevAuthLink("Email change verification", newEmail, url)
    const result = await deliver("email change verification", {
        to: newEmail,
        subject: "Confirm your new anon.li email address",
        text: `Finish moving your anon.li account to this address (the link expires in 1 hour):\n\n${url}\n\nIf you didn't ask to use this address for an anon.li account, you can ignore this email and nothing will change.`,
        render: async () =>
            React.createElement((await import("./templates/email-change-verification")).EmailChangeVerificationEmail, {
                url,
            }),
    })
    return process.env.NODE_ENV === "production" ? orThrow(result) : result
}

/** After an email change commits: tell the PREVIOUS address where the account went. */
export function sendEmailChangedNoticeEmail(previousEmail: string, newEmail: string) {
    const displayNewEmail = sanitizeEmailUserContent(newEmail, 254)
    const supportEmail = mailboxAddress("hi")
    return deliver("email changed notice", {
        to: previousEmail,
        subject: "Your anon.li email address was changed",
        text: `Your anon.li account now uses this address:\n${displayNewEmail}\n\nSign-in links, password resets and account emails go there from now on.\n\nWasn't you? Contact us right away at ${supportEmail} from this address so we can help you recover the account.`,
        render: async () =>
            React.createElement((await import("./templates/email-changed-notice")).EmailChangedNoticeEmail, {
                newEmail: displayNewEmail,
                supportEmail,
            }),
    })
}

export async function sendMagicLinkEmail(email: string, url: string, host: string) {
    logDevAuthLink("Magic sign-in", email, url)
    const result = await deliver("magic link", {
        to: email,
        subject: `Sign in to ${host}`,
        text: `Sign in to ${host}\n${url}\n\n`,
        render: async () => React.createElement((await import("./templates/magic-link")).MagicLinkEmail, { url, host }),
    })
    // Outside production the link is already on stdout (logDevAuthLink), so a
    // local setup without working email can still sign in.
    return process.env.NODE_ENV === "production" ? orThrow(result) : result
}

export async function sendOrganizationInvitationEmail(
    email: string,
    url: string,
    organizationName: string,
    inviterName: string,
) {
    // organizationName / inviterName are user-controlled content in an email the
    // inviter sends to an arbitrary address: defang them so mail clients can't
    // auto-link a domain-shaped name ("anon.li") into a phishing link.
    const safeOrgName = sanitizeEmailUserContent(organizationName)
    const safeInviterName = sanitizeEmailUserContent(inviterName)
    return orThrow(
        await deliver("organization invitation", {
            to: email,
            subject: sanitizeEmailSubject(`${safeInviterName} invited you to join ${safeOrgName} on anon.li`),
            text: `${safeInviterName} invited you to join ${safeOrgName} on anon.li.\nAccept the invitation: ${url}\n\n`,
            render: async () =>
                React.createElement((await import("./templates/organization-invitation")).OrganizationInvitationEmail, {
                    url,
                    organizationName: safeOrgName,
                    inviterName: safeInviterName,
                }),
        }),
    )
}

export function sendRecipientVerificationEmail(email: string, token: string) {
    const verificationUrl = `${publicEnv.NEXT_PUBLIC_APP_URL}/verify-recipient?token=${token}`
    return deliver("recipient verification", {
        to: email,
        subject: "Verify your email address - anon.li",
        render: async () =>
            React.createElement((await import("./templates/recipient-verification")).RecipientVerificationEmail, {
                verificationUrl,
                recipientEmail: email,
            }),
    })
}

// ─── Form ──────────────────────────────────────────────────────────────────

/** Notify a form's owner (or a team form's admins) of a new response. */
export function sendFormSubmissionEmail(
    email: string,
    details: { formTitle: string; submissionId: string; dashboardUrl: string },
) {
    // The title is user-controlled: strip header-injection/bidi characters and
    // defang links, like org and inviter names in invitation emails.
    const formTitle = sanitizeEmailUserContent(details.formTitle)
    return deliver("form submission", {
        to: email,
        subject: sanitizeEmailSubject(`New response to "${formTitle}"`),
        render: async () =>
            React.createElement((await import("./templates/form-submission")).FormSubmissionNotificationEmail, {
                formTitle,
                submissionId: details.submissionId,
                dashboardUrl: details.dashboardUrl,
                receivedAt: new Date(),
            }),
    })
}

// ─── Drop ──────────────────────────────────────────────────────────────────

export function sendDropExpiringEmail(email: string, hoursRemaining: number) {
    return deliver("drop expiring", {
        to: email,
        subject: sanitizeEmailSubject("Your drop expires soon"),
        render: async () =>
            React.createElement((await import("./templates/file-expiring")).FileExpiringEmail, { hoursRemaining }),
    })
}

/** Tell a drop owner (who turned on notifications) that their drop was downloaded. */
export function sendDropAccessedEmail(email: string, downloadCount: number) {
    return deliver("drop accessed", {
        to: email,
        subject: "Your drop was accessed",
        render: async () =>
            React.createElement((await import("./templates/file-downloaded")).FileDownloadedEmail, {
                downloadCount,
                // Server-local time means nothing to the recipient; render UTC
                // explicitly (like form notifications).
                downloadTime: new Date().toUTCString(),
            }),
    })
}

export function sendDownloadLimitReachedEmail(email: string, downloads: number) {
    return deliver("download limit reached", {
        to: email,
        subject: sanitizeEmailSubject("Download limit reached for a drop"),
        render: async () =>
            React.createElement((await import("./templates/download-limit")).DownloadLimitReachedEmail, { downloads }),
    })
}

/**
 * Notify a named drop recipient that files were shared with them. The `url` MUST
 * be keyless (`/d/{id}?r={token}`) — the decryption key never travels through
 * email. The download page immediately scrubs the access token from history.
 */
export async function sendDropSharedEmail(email: string, url: string, senderName: string, passwordProtected: boolean) {
    // senderName is user-controlled; defang it so mail clients can't auto-link
    // a domain-shaped name into a phishing link.
    const safeSender = sanitizeEmailUserContent(senderName)
    return orThrow(
        await deliver("drop shared", {
            to: email,
            subject: sanitizeEmailSubject(`${safeSender} shared encrypted files with you`),
            text: `${safeSender} shared encrypted files with you on anon.li.\nOpen them: ${url}\n\n`,
            render: async () =>
                React.createElement((await import("./templates/drop-shared")).DropSharedEmail, {
                    url,
                    senderName: safeSender,
                    passwordProtected,
                }),
        }),
    )
}

// ─── Domains and plan changes ──────────────────────────────────────────────

export function sendDomainDeletedEmail(email: string, domain: string) {
    const safeDomain = sanitizeDomain(domain)
    return deliver("domain deleted", {
        to: email,
        subject: sanitizeEmailSubject(`Domain "${safeDomain}" has been deleted`),
        render: async () =>
            React.createElement((await import("./templates/domain-deleted")).DomainDeletedEmail, {
                domain: safeDomain,
            }),
    })
}

export function sendDomainUnverifiedEmail(email: string, domain: string) {
    const safeDomain = sanitizeDomain(domain)
    return deliver("domain unverified", {
        to: email,
        subject: sanitizeEmailSubject(`Action Required: Verification lost for "${safeDomain}"`),
        render: async () =>
            React.createElement((await import("./templates/domain-unverified")).DomainUnverifiedEmail, {
                domain: safeDomain,
            }),
    })
}

export function sendDowngradeWarningEmail(
    email: string,
    excess: { excessRandom: number; excessCustom: number; excessDomains: number; excessRecipients: number },
    schedulingDate: Date,
    deletionDate: Date,
    drops?: { count: number; expiresAt: Date },
) {
    return deliver("downgrade warning", {
        to: email,
        subject: "Your anon.li account has been downgraded",
        render: async () =>
            React.createElement((await import("./templates/downgrade-warning")).DowngradeWarningEmail, {
                excessRandom: excess.excessRandom,
                excessCustom: excess.excessCustom,
                excessDomains: excess.excessDomains,
                excessRecipients: excess.excessRecipients,
                schedulingDate: longDate(schedulingDate),
                deletionDate: longDate(deletionDate),
                dropsExpiring: drops?.count ?? 0,
                dropExpiryDate: drops ? longDate(drops.expiresAt) : undefined,
            }),
    })
}

export function sendResourcesScheduledForRemovalEmail(
    email: string,
    resources: { aliases: { email: string; format: string }[]; domains: string[]; recipients: string[] },
    deletionDate: Date,
) {
    return deliver("resources scheduled for removal", {
        to: email,
        subject: "anon.li: Resources scheduled for removal",
        render: async () =>
            React.createElement(
                (await import("./templates/resources-scheduled-removal")).ResourcesScheduledRemovalEmail,
                {
                    aliases: resources.aliases,
                    domains: resources.domains,
                    recipients: resources.recipients,
                    deletionDate: longDate(deletionDate),
                },
            ),
    })
}

export function sendResourcesDeletedEmail(
    email: string,
    counts: { aliasesDeleted: number; domainsDeleted: number; recipientsDeleted: number; sparedCount: number },
) {
    return deliver("resources deleted", {
        to: email,
        subject: "anon.li: Resources have been removed",
        render: async () =>
            React.createElement((await import("./templates/resources-deleted")).ResourcesDeletedEmail, {
                aliasesDeleted: counts.aliasesDeleted,
                domainsDeleted: counts.domainsDeleted,
                recipientsDeleted: counts.recipientsDeleted,
                sparedCount: counts.sparedCount,
            }),
    })
}

// ─── Billing ───────────────────────────────────────────────────────────────

export function sendSubscriptionCanceledEmail(
    email: string,
    details: { stampedDrops: number; dropExpiry: Date; formRetentionDate: Date; href: string },
) {
    return deliver("subscription canceled", {
        to: email,
        subject: "Your anon.li subscription has ended",
        render: async () =>
            React.createElement((await import("./templates/subscription-canceled")).SubscriptionCanceledEmail, {
                stampedDrops: details.stampedDrops,
                dropExpiryDate: longDate(details.dropExpiry),
                formRetentionDate: longDate(details.formRetentionDate),
                href: details.href,
            }),
    })
}

/** A shorter plan is about to delete Form responses the previous one had kept. */
export function sendFormRetentionNoticeEmail(
    email: string,
    details: { responses: number; retentionDays: number; deleteFrom: Date; team: boolean },
) {
    return deliver("form retention notice", {
        to: email,
        subject: "anon.li: Form responses will be deleted",
        render: async () =>
            React.createElement((await import("./templates/form-retention-notice")).FormRetentionNoticeEmail, {
                responses: details.responses,
                retentionDays: details.retentionDays,
                deletionDate: longDate(details.deleteFrom),
                team: details.team,
            }),
    })
}

export function sendPaymentActionRequiredEmail(email: string, paymentUrl: string) {
    return deliver("payment action required", {
        from: emailFrom("billing"),
        to: email,
        subject: "Action Required: Complete your anon.li payment",
        text: `Your recent payment requires additional authentication.\n\nPlease complete your payment by visiting:\n${paymentUrl}\n\nThis is required to continue your anon.li subscription.\n\nIf you didn't make this purchase, please ignore this email.`,
        render: async () =>
            React.createElement((await import("./templates/payment-action-required")).PaymentActionRequiredEmail, {
                paymentUrl,
            }),
    })
}

export function sendCryptoPaymentConfirmationEmail(
    email: string,
    details: { product: string; tier: string; periodEnd: Date },
) {
    return deliver("crypto payment confirmation", {
        to: email,
        subject: "Your anon.li crypto payment has been confirmed",
        render: async () =>
            React.createElement(
                (await import("./templates/crypto-payment-confirmation")).CryptoPaymentConfirmationEmail,
                {
                    product: details.product,
                    tier: details.tier,
                    periodEnd: longDate(details.periodEnd),
                },
            ),
    })
}

/** A paid crypto invoice was held for review because a card subscription is still live. */
export function sendCryptoPaymentReviewEmail(
    email: string,
    details: { product: string; tier: string; reason: "subscription_conflict" | "plan_change_unpriced" },
) {
    return deliver("crypto payment review", {
        to: email,
        subject: "We received your crypto payment",
        render: async () =>
            React.createElement((await import("./templates/crypto-payment-review")).CryptoPaymentReviewEmail, details),
    })
}

export function sendCryptoInvoiceReminderEmail(
    email: string,
    details: { product: string; tier: string; priceUsd: number; payCurrency: string; hoursPending: number },
    idempotencyKey?: string,
) {
    return deliver("crypto invoice reminder", {
        from: emailFrom("billing"),
        to: email,
        subject: "Your anon.li crypto payment is still pending",
        render: async () =>
            React.createElement(
                (await import("./templates/crypto-invoice-reminder")).CryptoInvoiceReminderEmail,
                details,
            ),
        idempotencyKey,
    })
}

export function sendCryptoInvoiceExpiredEmail(
    email: string,
    details: { product: string; tier: string; priceUsd: number },
    idempotencyKey?: string,
) {
    return deliver("crypto invoice expired", {
        from: emailFrom("billing"),
        to: email,
        subject: "Your crypto invoice expired — finish with a card in 30 seconds",
        render: async () =>
            React.createElement(
                (await import("./templates/crypto-invoice-expired")).CryptoInvoiceExpiredEmail,
                details,
            ),
        idempotencyKey,
    })
}

export function sendCryptoRenewalReminderEmail(
    email: string,
    details: { daysRemaining: number; product: string; tier: string },
    idempotencyKey?: string,
) {
    return deliver("crypto renewal reminder", {
        to: email,
        subject: `Your anon.li plan expires in ${details.daysRemaining} ${details.daysRemaining === 1 ? "day" : "days"}`,
        render: async () =>
            React.createElement((await import("./templates/crypto-renewal-reminder")).CryptoRenewalReminderEmail, {
                daysRemaining: details.daysRemaining,
                product: details.product,
                tier: details.tier,
            }),
        idempotencyKey,
    })
}

// ─── Growth (carry one-click unsubscribe) ──────────────────────────────────

const DRIP_EMAILS = {
    1: { subject: "Create your first anon.li alias in 30 seconds", template: "drip-day1" },
    3: { subject: "Send a file with end-to-end encryption", template: "drip-day3" },
    7: { subject: "anon.li in your browser, terminal, and AI agent", template: "drip-day7" },
    14: { subject: "Free is great. Here's when Plus earns its keep.", template: "drip-day14" },
} as const

async function loadDripTemplate(day: keyof typeof DRIP_EMAILS) {
    switch (day) {
        case 1:
            return (await import("./templates/drip-day1")).DripDay1Email
        case 3:
            return (await import("./templates/drip-day3")).DripDay3Email
        case 7:
            return (await import("./templates/drip-day7")).DripDay7Email
        case 14:
            return (await import("./templates/drip-day14")).DripDay14Email
    }
}

function sendDripEmail(day: keyof typeof DRIP_EMAILS, email: string, userId: string) {
    return deliver(`drip day-${day}`, {
        to: email,
        subject: DRIP_EMAILS[day].subject,
        render: async () =>
            React.createElement(await loadDripTemplate(day), { unsubscribeUrl: buildUnsubscribeUrl(userId) }),
        headers: unsubscribeHeaders(userId),
        idempotencyKey: `drip-day-${day}/${userId}`,
    })
}

export const sendDripDay1Email = (email: string, userId: string) => sendDripEmail(1, email, userId)
export const sendDripDay3Email = (email: string, userId: string) => sendDripEmail(3, email, userId)
export const sendDripDay7Email = (email: string, userId: string) => sendDripEmail(7, email, userId)
export const sendDripDay14Email = (email: string, userId: string) => sendDripEmail(14, email, userId)

export function sendPowerUserUpsellEmail(
    email: string,
    userId: string,
    details: {
        aliasCount: number
        emailsForwarded: number
        suggestedTier: "plus" | "pro"
        aliasLimit: number
        price: string
        bundlePrice: string
    },
) {
    const planLabel = details.suggestedTier === "pro" ? "Pro" : "Plus"
    return deliver("power-user upsell", {
        to: email,
        subject: `You've forwarded ${details.emailsForwarded.toLocaleString("en-US")} emails — ${planLabel} lifts your limits`,
        render: async () =>
            React.createElement((await import("./templates/power-user-upsell")).PowerUserUpsellEmail, {
                ...details,
                unsubscribeUrl: buildUnsubscribeUrl(userId),
            }),
        headers: unsubscribeHeaders(userId),
        idempotencyKey: `power-user-upsell/${userId}`,
    })
}

/**
 * Abandoned-checkout recovery email, sent once per user (throttled at the
 * webhook) when a Stripe Checkout Session expires unpaid ~24 h after creation.
 * `idempotencyKey` (per checkout session) keeps webhook replays from
 * double-sending at the provider level too.
 */
export function sendCheckoutRecoveryEmail(
    email: string,
    userId: string,
    details: { product: string | null; tier: string | null },
    idempotencyKey: string,
) {
    return deliver("checkout recovery", {
        to: email,
        subject: "Everything OK? Your anon.li checkout expired",
        render: async () =>
            React.createElement((await import("./templates/checkout-recovery")).CheckoutRecoveryEmail, {
                product: details.product,
                tier: details.tier,
                unsubscribeUrl: buildUnsubscribeUrl(userId),
            }),
        headers: unsubscribeHeaders(userId),
        idempotencyKey,
    })
}

// ─── Abuse and moderation ──────────────────────────────────────────────────

/**
 * Staff alert for a newly filed abuse report. Carries only the enum fields and
 * the resource id — never the reporter's free-text description, contact email
 * or a drop decryption key; those stay in the admin panel.
 */
export function sendAbuseReportNotificationEmail(
    email: string,
    report: { serviceType: string; resourceId: string; reason: string; priority: string },
) {
    return deliver("abuse report notification", {
        to: email,
        subject: sanitizeEmailSubject(`[${report.priority}] New ${report.serviceType} abuse report: ${report.reason}`),
        render: async () =>
            React.createElement((await import("./templates/abuse-report-notification")).AbuseReportNotificationEmail, {
                serviceType: report.serviceType,
                resourceId: sanitizeEmailUserContent(report.resourceId, 500),
                searchId: report.resourceId,
                reason: report.reason,
                priority: report.priority,
            }),
    })
}

/** Confirmation to someone who filed an abuse report with a contact address. */
export function sendReportConfirmationEmail(email: string, trackingToken: string) {
    return deliver("report confirmation", {
        to: email,
        subject: "Abuse Report Received - anon.li",
        render: async () =>
            React.createElement((await import("./templates/report-confirmation")).ReportConfirmationEmail, {
                trackingToken,
            }),
    })
}

/** Tells a reporter their abuse report was reviewed or resolved. */
export function sendReportResolvedEmail(email: string, status: string) {
    return deliver("report resolved", {
        to: email,
        subject: status === "resolved" ? "Your abuse report has been resolved" : "Your abuse report has been reviewed",
        render: async () =>
            React.createElement((await import("./templates/report-resolved")).ReportResolvedEmail, { status }),
    })
}

export function sendDropTakedownEmail(
    email: string,
    details: { fileId: string; reason: string; strikeCount: number; isBanned: boolean },
) {
    return deliver("drop takedown", {
        to: email,
        subject: "Your anon.li drop was removed",
        render: async () => React.createElement((await import("./templates/drop-takedown")).DropTakedownEmail, details),
    })
}

export function sendFormTakedownEmail(
    email: string,
    details: { formId: string; formTitle: string; reason: string; strikeCount: number; isBanned: boolean },
) {
    return deliver("form takedown", {
        to: email,
        subject: "Your anon.li form was removed",
        render: async () => React.createElement((await import("./templates/form-takedown")).FormTakedownEmail, details),
    })
}

export function sendAliasTakedownEmail(
    email: string,
    details: { aliasEmail: string; reason: string; strikeCount: number; isBanned: boolean },
) {
    return deliver("alias takedown", {
        to: email,
        subject: "Your anon.li alias was disabled",
        render: async () =>
            React.createElement((await import("./templates/alias-takedown")).AliasTakedownEmail, details),
    })
}

export function sendAbuseWarningEmail(email: string, reason: string) {
    return deliver("policy warning", {
        to: email,
        subject: "Policy Warning - anon.li",
        render: async () =>
            React.createElement((await import("./templates/abuse-warning")).AbuseWarningEmail, { reason }),
    })
}
