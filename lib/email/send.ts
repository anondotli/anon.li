import "server-only"

import React from "react"
import { Resend } from "resend"

import { env } from "@/lib/env"
import { createLogger } from "@/lib/logger"
import { publicEnv } from "@/lib/public-env"
import { sanitizeEmailSubject, sanitizeEmailUserContent, sanitizeDomain } from "@/lib/utils"

import { emailFrom } from "./from"
import { unsubscribeUrl as buildUnsubscribeUrl } from "./unsubscribe"

// RFC 8058 one-click unsubscribe headers for growth emails.
// Gmail/Yahoo render a native "Unsubscribe" button when these are present.
function unsubscribeHeaders(userId: string) {
    const url = buildUnsubscribeUrl(userId)
    return {
        "List-Unsubscribe": `<${url}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
}

const logger = createLogger("Resend")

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

// Lazy initialization to avoid build errors when API key is not set
let resendClient: Resend | null = null

function getResendClient(): Resend {
    if (!resendClient) {
        const apiKey = env.AUTH_RESEND_KEY
        if (!apiKey) {
            throw new Error("AUTH_RESEND_KEY environment variable is not set")
        }
        resendClient = new Resend(apiKey)
    }
    return resendClient
}

export async function sendWelcomeEmail(email: string, userId: string) {
    try {
        const resend = getResendClient()
        const { WelcomeEmail } = await import("@/lib/email/templates/welcome")

        const { data, error } = await resend.emails.send(
            {
                from: emailFrom(),
                to: email,
                subject: "Welcome to anon.li — your privacy toolkit is ready",
                react: React.createElement(WelcomeEmail),
            },
            {
                // Sent from either the create hook or the verification hook; the
                // key collapses any overlap (e.g. a double-clicked verify link).
                idempotencyKey: `welcome/${userId}`,
            },
        )

        if (error) {
            logger.error("Failed to send welcome email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send welcome email", error)
        return { success: false, error }
    }
}

export async function sendAccountVerificationEmail(email: string, url: string) {
    logDevAuthLink("Email verification", email, url)
    try {
        const resend = getResendClient()
        const { AccountVerificationEmail } = await import("@/lib/email/templates/account-verification")

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: "Verify your anon.li email address",
            text: `Verify your email address to finish setting up your anon.li account.\n\n${url}\n\nIf you didn't create this account, you can ignore this email.`,
            react: React.createElement(AccountVerificationEmail, { url }),
        })

        if (error) {
            logger.error("Failed to send account verification email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send account verification email", error)
        return { success: false, error }
    }
}

export async function sendPasswordResetEmail(email: string, url: string) {
    logDevAuthLink("Password reset", email, url)
    try {
        const resend = getResendClient()
        const { PasswordResetEmail } = await import("@/lib/email/templates/password-reset")

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: "Reset your anon.li password",
            text: `Reset your anon.li password using the secure link below:\n\n${url}\n\nResetting your password makes previously encrypted vault data permanently inaccessible. After signing back in, you will need to create a new vault.\n\nIf you didn't request this, you can ignore this email.`,
            react: React.createElement(PasswordResetEmail, { url }),
        })

        if (error) {
            logger.error("Failed to send password reset email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send password reset email", error)
        return { success: false, error }
    }
}

export async function sendSubscriptionCanceledEmail(email: string, expiryDate: Date) {
    try {
        const resend = getResendClient()
        const { SubscriptionCanceledEmail } = await import("@/lib/email/templates/subscription-canceled")
        const formattedDate = expiryDate.toLocaleDateString("en-US", {
            year: "numeric",
            month: "long",
            day: "numeric",
        })

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: "Your anon.li subscription has ended",
            react: React.createElement(SubscriptionCanceledEmail, { expiryDate: formattedDate }),
        })

        if (error) {
            logger.error("Failed to send subscription canceled email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send subscription canceled email", error)
        return { success: false, error }
    }
}

export async function sendPaymentActionRequiredEmail(email: string, paymentUrl: string) {
    try {
        const resend = getResendClient()
        const { PaymentActionRequiredEmail } = await import("@/lib/email/templates/payment-action-required")

        const { data, error } = await resend.emails.send({
            from: emailFrom("billing"),
            to: email,
            subject: "Action Required: Complete your anon.li payment",
            text: `Your recent payment requires additional authentication.\n\nPlease complete your payment by visiting:\n${paymentUrl}\n\nThis is required to continue your anon.li subscription.\n\nIf you didn't make this purchase, please ignore this email.`,
            react: React.createElement(PaymentActionRequiredEmail, { paymentUrl }),
        })

        if (error) {
            logger.error("Failed to send payment action required email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send payment action required email", error)
        return { success: false, error }
    }
}

export async function sendDropExpiringEmail(email: string, hoursRemaining: number) {
    try {
        const resend = getResendClient()
        const { FileExpiringEmail } = await import("@/lib/email/templates/file-expiring")

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: sanitizeEmailSubject(`Your drop expires soon`),
            react: React.createElement(FileExpiringEmail, { hoursRemaining }),
        })

        if (error) {
            logger.error("Failed to send drop expiring email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send drop expiring email", error)
        return { success: false, error }
    }
}

export async function sendDownloadLimitReachedEmail(email: string, downloads: number) {
    try {
        const resend = getResendClient()
        const { DownloadLimitReachedEmail } = await import("@/lib/email/templates/download-limit")

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: sanitizeEmailSubject(`Download limit reached for a drop`),
            react: React.createElement(DownloadLimitReachedEmail, { downloads }),
        })

        if (error) {
            logger.error("Failed to send download limit reached email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send download limit reached email", error)
        return { success: false, error }
    }
}

export async function sendDomainDeletedEmail(email: string, domain: string) {
    try {
        const resend = getResendClient()
        const { DomainDeletedEmail } = await import("@/lib/email/templates/domain-deleted")
        const safeDomain = sanitizeDomain(domain)

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: sanitizeEmailSubject(`Domain "${safeDomain}" has been deleted`),
            react: React.createElement(DomainDeletedEmail, { domain: safeDomain }),
        })

        if (error) {
            logger.error("Failed to send domain deleted email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send domain deleted email", error)
        return { success: false, error }
    }
}

export async function sendDomainUnverifiedEmail(email: string, domain: string) {
    try {
        const resend = getResendClient()
        const { DomainUnverifiedEmail } = await import("@/lib/email/templates/domain-unverified")
        const safeDomain = sanitizeDomain(domain)

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: sanitizeEmailSubject(`Action Required: Verification lost for "${safeDomain}"`),
            react: React.createElement(DomainUnverifiedEmail, { domain: safeDomain }),
        })

        if (error) {
            logger.error("Failed to send domain unverified email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send domain unverified email", error)
        return { success: false, error }
    }
}

export async function sendMagicLinkEmail(email: string, url: string, host: string) {
    logDevAuthLink("Magic sign-in", email, url)
    try {
        const resend = getResendClient()
        const { MagicLinkEmail } = await import("@/lib/email/templates/magic-link")

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: `Sign in to ${host}`,
            text: `Sign in to ${host}\n${url}\n\n`,
            react: React.createElement(MagicLinkEmail, { url, host }),
        })

        if (error) throw error

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send magic link email", error)
        // Outside production the link is already on stdout (logDevAuthLink), so
        // a local setup without working email can still sign in.
        if (process.env.NODE_ENV !== "production") return { success: false, error }
        throw error
    }
}

export async function sendOrganizationInvitationEmail(
    email: string,
    url: string,
    organizationName: string,
    inviterName: string,
) {
    try {
        const resend = getResendClient()
        const { OrganizationInvitationEmail } = await import("@/lib/email/templates/organization-invitation")

        // organizationName / inviterName are user-controlled content in an email
        // the inviter sends to an arbitrary address: defang them so mail clients
        // can't auto-link a domain-shaped name ("anon.li") into a phishing link.
        const safeOrgName = sanitizeEmailUserContent(organizationName)
        const safeInviterName = sanitizeEmailUserContent(inviterName)

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: sanitizeEmailSubject(`${safeInviterName} invited you to join ${safeOrgName} on anon.li`),
            text: `${safeInviterName} invited you to join ${safeOrgName} on anon.li.\nAccept the invitation: ${url}\n\n`,
            react: React.createElement(OrganizationInvitationEmail, {
                url,
                organizationName: safeOrgName,
                inviterName: safeInviterName,
            }),
        })

        if (error) {
            logger.error("Failed to send organization invitation email", error)
            throw error
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send organization invitation email", error)
        throw error
    }
}

/**
 * Notify a named drop recipient that files were shared with them. The `url` MUST
 * be keyless (`/d/{id}?r={token}`) — the decryption key never travels through
 * email. The download page immediately scrubs the access token from history.
 */
export async function sendDropSharedEmail(email: string, url: string, senderName: string, passwordProtected: boolean) {
    try {
        const resend = getResendClient()
        const { DropSharedEmail } = await import("@/lib/email/templates/drop-shared")

        // senderName is user-controlled; defang it so mail clients can't auto-link
        // a domain-shaped name into a phishing link.
        const safeSender = sanitizeEmailUserContent(senderName)

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: sanitizeEmailSubject(`${safeSender} shared encrypted files with you`),
            text: `${safeSender} shared encrypted files with you on anon.li.\nOpen them: ${url}\n\n`,
            react: React.createElement(DropSharedEmail, { url, senderName: safeSender, passwordProtected }),
        })

        if (error) {
            logger.error("Failed to send drop shared email", error)
            throw error
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send drop shared email", error)
        throw error
    }
}

interface SendEmailProps {
    to: string
    subject: string
    react: React.ReactElement
    from?: string
}

export async function sendEmail({ to, subject, react, from = emailFrom() }: SendEmailProps) {
    try {
        const resend = getResendClient()

        const { data, error } = await resend.emails.send({
            from,
            to,
            subject,
            react,
        })

        if (error) {
            logger.error("Failed to send email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send email", error)
        return { success: false, error }
    }
}

export async function sendRecipientVerificationEmail(email: string, token: string) {
    try {
        const resend = getResendClient()
        const { RecipientVerificationEmail } = await import("@/lib/email/templates/recipient-verification")
        const verificationUrl = `${publicEnv.NEXT_PUBLIC_APP_URL}/verify-recipient?token=${token}`

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: "Verify your email address - anon.li",
            react: React.createElement(RecipientVerificationEmail, { verificationUrl, recipientEmail: email }),
        })

        if (error) {
            logger.error("Failed to send recipient verification email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send recipient verification email", error)
        return { success: false, error }
    }
}

export async function sendDowngradeWarningEmail(
    email: string,
    excess: { excessRandom: number; excessCustom: number; excessDomains: number; excessRecipients: number },
    schedulingDate: Date,
    deletionDate: Date,
    drops?: { count: number; expiresAt: Date },
) {
    try {
        const resend = getResendClient()
        const { DowngradeWarningEmail } = await import("@/lib/email/templates/downgrade-warning")
        const formatDate = (d: Date) =>
            d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: "Your anon.li account has been downgraded",
            react: React.createElement(DowngradeWarningEmail, {
                excessRandom: excess.excessRandom,
                excessCustom: excess.excessCustom,
                excessDomains: excess.excessDomains,
                excessRecipients: excess.excessRecipients,
                schedulingDate: formatDate(schedulingDate),
                deletionDate: formatDate(deletionDate),
                dropsExpiring: drops?.count ?? 0,
                dropExpiryDate: drops ? formatDate(drops.expiresAt) : undefined,
            }),
        })

        if (error) {
            logger.error("Failed to send downgrade warning email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send downgrade warning email", error)
        return { success: false, error }
    }
}

export async function sendResourcesScheduledForRemovalEmail(
    email: string,
    resources: { aliases: { email: string; format: string }[]; domains: string[]; recipients: string[] },
    deletionDate: Date,
) {
    try {
        const resend = getResendClient()
        const { ResourcesScheduledRemovalEmail } = await import("@/lib/email/templates/resources-scheduled-removal")
        const formattedDate = deletionDate.toLocaleDateString("en-US", {
            year: "numeric",
            month: "long",
            day: "numeric",
        })

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: "anon.li: Resources scheduled for removal",
            react: React.createElement(ResourcesScheduledRemovalEmail, {
                aliases: resources.aliases,
                domains: resources.domains,
                recipients: resources.recipients,
                deletionDate: formattedDate,
            }),
        })

        if (error) {
            logger.error("Failed to send resources scheduled email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send resources scheduled email", error)
        return { success: false, error }
    }
}

export async function sendResourcesDeletedEmail(
    email: string,
    counts: { aliasesDeleted: number; domainsDeleted: number; recipientsDeleted: number; sparedCount: number },
) {
    try {
        const resend = getResendClient()
        const { ResourcesDeletedEmail } = await import("@/lib/email/templates/resources-deleted")

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: "anon.li: Resources have been removed",
            react: React.createElement(ResourcesDeletedEmail, {
                aliasesDeleted: counts.aliasesDeleted,
                domainsDeleted: counts.domainsDeleted,
                recipientsDeleted: counts.recipientsDeleted,
                sparedCount: counts.sparedCount,
            }),
        })

        if (error) {
            logger.error("Failed to send resources deleted email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send resources deleted email", error)
        return { success: false, error }
    }
}

export async function sendCryptoPaymentConfirmationEmail(
    email: string,
    details: { product: string; tier: string; periodEnd: Date },
) {
    try {
        const resend = getResendClient()
        const { CryptoPaymentConfirmationEmail } = await import("@/lib/email/templates/crypto-payment-confirmation")
        const formattedDate = details.periodEnd.toLocaleDateString("en-US", {
            year: "numeric",
            month: "long",
            day: "numeric",
        })

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: "Your anon.li crypto payment has been confirmed",
            react: React.createElement(CryptoPaymentConfirmationEmail, {
                product: details.product,
                tier: details.tier,
                periodEnd: formattedDate,
            }),
        })

        if (error) {
            logger.error("Failed to send crypto payment confirmation email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send crypto payment confirmation email", error)
        return { success: false, error }
    }
}

export async function sendDripDay1Email(email: string, userId: string) {
    try {
        const resend = getResendClient()
        const { DripDay1Email } = await import("@/lib/email/templates/drip-day1")
        const unsub = buildUnsubscribeUrl(userId)

        const { data, error } = await resend.emails.send(
            {
                from: emailFrom(),
                to: email,
                subject: "Create your first anon.li alias in 30 seconds",
                react: React.createElement(DripDay1Email, { unsubscribeUrl: unsub }),
                headers: unsubscribeHeaders(userId),
            },
            {
                idempotencyKey: `drip-day-1/${userId}`,
            },
        )

        if (error) {
            logger.error("Failed to send drip day-1 email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send drip day-1 email", error)
        return { success: false, error }
    }
}

export async function sendDripDay3Email(email: string, userId: string) {
    try {
        const resend = getResendClient()
        const { DripDay3Email } = await import("@/lib/email/templates/drip-day3")
        const unsub = buildUnsubscribeUrl(userId)

        const { data, error } = await resend.emails.send(
            {
                from: emailFrom(),
                to: email,
                subject: "Send a file with end-to-end encryption",
                react: React.createElement(DripDay3Email, { unsubscribeUrl: unsub }),
                headers: unsubscribeHeaders(userId),
            },
            {
                idempotencyKey: `drip-day-3/${userId}`,
            },
        )

        if (error) {
            logger.error("Failed to send drip day-3 email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send drip day-3 email", error)
        return { success: false, error }
    }
}

export async function sendDripDay7Email(email: string, userId: string) {
    try {
        const resend = getResendClient()
        const { DripDay7Email } = await import("@/lib/email/templates/drip-day7")
        const unsub = buildUnsubscribeUrl(userId)

        const { data, error } = await resend.emails.send(
            {
                from: emailFrom(),
                to: email,
                subject: "anon.li in your browser, terminal, and AI agent",
                react: React.createElement(DripDay7Email, { unsubscribeUrl: unsub }),
                headers: unsubscribeHeaders(userId),
            },
            {
                idempotencyKey: `drip-day-7/${userId}`,
            },
        )

        if (error) {
            logger.error("Failed to send drip day-7 email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send drip day-7 email", error)
        return { success: false, error }
    }
}

export async function sendDripDay14Email(email: string, userId: string) {
    try {
        const resend = getResendClient()
        const { DripDay14Email } = await import("@/lib/email/templates/drip-day14")
        const unsub = buildUnsubscribeUrl(userId)

        const { data, error } = await resend.emails.send(
            {
                from: emailFrom(),
                to: email,
                subject: "Free is great. Here's when Plus earns its keep.",
                react: React.createElement(DripDay14Email, { unsubscribeUrl: unsub }),
                headers: unsubscribeHeaders(userId),
            },
            {
                idempotencyKey: `drip-day-14/${userId}`,
            },
        )

        if (error) {
            logger.error("Failed to send drip day-14 email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send drip day-14 email", error)
        return { success: false, error }
    }
}

export async function sendCryptoInvoiceReminderEmail(
    email: string,
    details: { product: string; tier: string; priceUsd: number; payCurrency: string; hoursPending: number },
    idempotencyKey?: string,
) {
    try {
        const resend = getResendClient()
        const { CryptoInvoiceReminderEmail } = await import("@/lib/email/templates/crypto-invoice-reminder")

        const { data, error } = await resend.emails.send(
            {
                from: emailFrom("billing"),
                to: email,
                subject: "Your anon.li crypto payment is still pending",
                react: React.createElement(CryptoInvoiceReminderEmail, details),
            },
            {
                idempotencyKey,
            },
        )

        if (error) {
            logger.error("Failed to send crypto invoice reminder email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send crypto invoice reminder email", error)
        return { success: false, error }
    }
}

export async function sendCryptoInvoiceExpiredEmail(
    email: string,
    details: { product: string; tier: string; priceUsd: number },
    idempotencyKey?: string,
) {
    try {
        const resend = getResendClient()
        const { CryptoInvoiceExpiredEmail } = await import("@/lib/email/templates/crypto-invoice-expired")

        const { data, error } = await resend.emails.send(
            {
                from: emailFrom("billing"),
                to: email,
                subject: "Your crypto invoice expired — finish with a card in 30 seconds",
                react: React.createElement(CryptoInvoiceExpiredEmail, details),
            },
            {
                idempotencyKey,
            },
        )

        if (error) {
            logger.error("Failed to send crypto invoice expired email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send crypto invoice expired email", error)
        return { success: false, error }
    }
}

export async function sendPowerUserUpsellEmail(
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
    try {
        const resend = getResendClient()
        const { PowerUserUpsellEmail } = await import("@/lib/email/templates/power-user-upsell")

        const planLabel = details.suggestedTier === "pro" ? "Pro" : "Plus"
        const unsub = buildUnsubscribeUrl(userId)
        const { data, error } = await resend.emails.send(
            {
                from: emailFrom(),
                to: email,
                subject: `You've forwarded ${details.emailsForwarded.toLocaleString()} emails — ${planLabel} lifts your limits`,
                react: React.createElement(PowerUserUpsellEmail, { ...details, unsubscribeUrl: unsub }),
                headers: unsubscribeHeaders(userId),
            },
            {
                idempotencyKey: `power-user-upsell/${userId}`,
            },
        )

        if (error) {
            logger.error("Failed to send power-user upsell email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send power-user upsell email", error)
        return { success: false, error }
    }
}

export async function sendCryptoRenewalReminderEmail(
    email: string,
    details: { daysRemaining: number; product: string; tier: string },
    idempotencyKey?: string,
) {
    try {
        const resend = getResendClient()
        const { CryptoRenewalReminderEmail } = await import("@/lib/email/templates/crypto-renewal-reminder")

        const { data, error } = await resend.emails.send(
            {
                from: emailFrom(),
                to: email,
                subject: `Your anon.li plan expires in ${details.daysRemaining} ${details.daysRemaining === 1 ? "day" : "days"}`,
                react: React.createElement(CryptoRenewalReminderEmail, {
                    daysRemaining: details.daysRemaining,
                    product: details.product,
                    tier: details.tier,
                }),
            },
            {
                idempotencyKey,
            },
        )

        if (error) {
            logger.error("Failed to send crypto renewal reminder email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send crypto renewal reminder email", error)
        return { success: false, error }
    }
}

/**
 * Abandoned-checkout recovery email (WS2). Sent once per user (throttled at the
 * webhook) when a Stripe Checkout Session expires unpaid ~24 h after creation.
 * Growth email → carries the RFC 8058 one-click unsubscribe headers and the
 * footer unsubscribe link; `idempotencyKey` (per checkout session) keeps
 * webhook replays from double-sending at the provider level too.
 */
export async function sendCheckoutRecoveryEmail(
    email: string,
    userId: string,
    details: { product: string | null; tier: string | null },
    idempotencyKey: string,
) {
    try {
        const resend = getResendClient()
        const { CheckoutRecoveryEmail } = await import("@/lib/email/templates/checkout-recovery")

        const unsub = buildUnsubscribeUrl(userId)
        const { data, error } = await resend.emails.send(
            {
                from: emailFrom(),
                to: email,
                subject: "Everything OK? Your anon.li checkout expired",
                react: React.createElement(CheckoutRecoveryEmail, {
                    product: details.product,
                    tier: details.tier,
                    unsubscribeUrl: unsub,
                }),
                headers: unsubscribeHeaders(userId),
            },
            {
                idempotencyKey,
            },
        )

        if (error) {
            logger.error("Failed to send checkout recovery email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send checkout recovery email", error)
        return { success: false, error }
    }
}

/**
 * Staff alert for a newly filed abuse report. Carries only the enum fields and
 * the resource id — never the reporter's free-text description, contact email
 * or a drop decryption key; those stay in the admin panel.
 */
export async function sendAbuseReportNotificationEmail(
    email: string,
    report: { serviceType: string; resourceId: string; reason: string; priority: string },
) {
    try {
        const resend = getResendClient()
        const { AbuseReportNotificationEmail } = await import("@/lib/email/templates/abuse-report-notification")

        const { data, error } = await resend.emails.send({
            from: emailFrom(),
            to: email,
            subject: sanitizeEmailSubject(
                `[${report.priority}] New ${report.serviceType} abuse report: ${report.reason}`,
            ),
            react: React.createElement(AbuseReportNotificationEmail, {
                serviceType: report.serviceType,
                resourceId: sanitizeEmailUserContent(report.resourceId, 500),
                searchId: report.resourceId,
                reason: report.reason,
                priority: report.priority,
            }),
        })

        if (error) {
            logger.error("Failed to send abuse report notification email", error)
            return { success: false, error }
        }

        return { success: true, data }
    } catch (error) {
        logger.error("Failed to send abuse report notification email", error)
        return { success: false, error }
    }
}
