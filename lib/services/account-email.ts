import "server-only"

import { createHash } from "node:crypto"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { ownerWhere, personalScope } from "@/lib/auth/ownership"
import { stripe } from "@/lib/billing/stripe"
import { getDefaultRecipient, getRecipientByScopeAndEmail } from "@/lib/data/recipient"
import { sendEmailChangedNoticeEmail } from "@/lib/email/send"
import { getRedis } from "@/lib/infra/redis"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/services/audit"

const logger = createLogger("AccountEmail")

/**
 * Covers both email-change links (one hour each) with room for the user to
 * switch inboxes; an unconsumed choice simply expires.
 */
const FORWARDING_CHOICE_TTL_SECONDS = 3 * 60 * 60

/**
 * One key per (user, requested address), so several pending requests keep
 * their own choice. The address is hashed: Redis never holds it.
 */
function forwardingChoiceKey(userId: string, newEmail: string): string {
    const digest = createHash("sha256").update(newEmail.trim().toLowerCase()).digest("hex")
    return `email-change:forwarding:${userId}:${digest}`
}

/**
 * Record whether the pending change to `newEmail` should also move alias
 * forwarding. The email-change links are stateless, so the choice made in
 * Settings waits here until the change commits. Throws when Redis is
 * unavailable: the caller must not send links for a choice it can't honour.
 */
export async function rememberForwardingChoice(userId: string, newEmail: string, moveForwarding: boolean) {
    const key = forwardingChoiceKey(userId, newEmail)
    if (moveForwarding) {
        await getRedis().set(key, "move", { ex: FORWARDING_CHOICE_TTL_SECONDS })
    } else {
        await getRedis().del(key)
    }
}

/** Take (and clear) the choice stored for this exact address. */
async function consumeForwardingChoice(userId: string, newEmail: string): Promise<boolean> {
    return (await getRedis().getdel<string>(forwardingChoiceKey(userId, newEmail))) === "move"
}

export interface AccountEmailForwarding {
    /** Whether a personal forwarding recipient uses the account email. */
    accountEmailIsRecipient: boolean
    /** The personal default recipient's address, if any. */
    defaultRecipientEmail: string | null
}

/** How the account email relates to the user's personal alias forwarding (Settings and the landing page). */
export async function getAccountEmailForwarding(userId: string, accountEmail: string): Promise<AccountEmailForwarding> {
    const scope = personalScope(userId)
    const [accountRecipient, defaultRecipient] = await Promise.all([
        getRecipientByScopeAndEmail(scope, accountEmail.toLowerCase()),
        getDefaultRecipient(scope),
    ])
    return {
        accountEmailIsRecipient: accountRecipient !== null,
        defaultRecipientEmail: defaultRecipient?.email ?? null,
    }
}

type ForwardingOutcome = "moved" | "adopted" | "none"

/**
 * Point the user's personal forwarding at the new address. The recipient for
 * the previous address is renamed in place, so every alias routed to it and
 * its default status follow, its PGP key stays attached (dropping it would
 * silently downgrade forwarded mail to plaintext), and the recipient count
 * (plan limit) is unchanged. If the new address is already a recipient, that
 * one is marked verified (the change just proved it) and takes over as
 * default; aliases routed to the old one are left for the user to reassign.
 * Team (organization) recipients are never touched.
 */
async function moveForwarding(userId: string, previousEmail: string, newEmail: string): Promise<ForwardingOutcome> {
    const where = ownerWhere(personalScope(userId))
    return prisma.$transaction(async (tx) => {
        const previous = await tx.recipient.findFirst({ where: { ...where, email: previousEmail } })
        if (!previous) return "none"
        const verifiedNow = { verified: true, verificationToken: null, verificationExpiry: null }

        const existing = await tx.recipient.findFirst({ where: { ...where, email: newEmail } })
        if (!existing) {
            await tx.recipient.update({ where: { id: previous.id }, data: { email: newEmail, ...verifiedNow } })
            return "moved"
        }

        await tx.recipient.update({ where: { id: existing.id }, data: verifiedNow })
        if (previous.isDefault) {
            await tx.recipient.updateMany({ where: { ...where, isDefault: true }, data: { isDefault: false } })
            await tx.recipient.update({ where: { id: existing.id }, data: { isDefault: true } })
        }
        return "adopted"
    })
}

/**
 * Keep Stripe receipts and invoices going to the account: update every Stripe
 * customer this user pays through whose email is still the previous address.
 * A billing email the user set separately (e.g. in the billing portal) is left alone.
 */
async function syncStripeCustomerEmail(userId: string, previousEmail: string, newEmail: string): Promise<void> {
    const subscriptions = await prisma.subscription.findMany({
        where: { userId, provider: "stripe", providerCustomerId: { not: null } },
        select: { providerCustomerId: true },
        distinct: ["providerCustomerId"],
    })
    for (const { providerCustomerId } of subscriptions) {
        if (!providerCustomerId) continue
        const customer = await stripe.customers.retrieve(providerCustomerId)
        if (customer.deleted || customer.email?.toLowerCase() !== previousEmail) continue
        await stripe.customers.update(providerCustomerId, { email: newEmail })
    }
}

export interface CompletedEmailChange {
    userId: string
    previousEmail: string
    newEmail: string
}

/**
 * Follow-up work once an email change has committed. Runs after the user row
 * is updated, so a failing step is logged and never undoes or fails the
 * change. Other sessions stay signed in on purpose: completing a change takes
 * a session AND the current inbox, so whoever did it already controls the
 * account; revoking the rest would only lock the owner out of devices they
 * could use to react. The owner can still sign out devices from Settings.
 */
export async function finalizeEmailChange(change: CompletedEmailChange): Promise<void> {
    const { userId, previousEmail, newEmail } = change

    let forwarding: ForwardingOutcome = "none"
    try {
        if (await consumeForwardingChoice(userId, newEmail)) {
            forwarding = await moveForwarding(userId, previousEmail, newEmail)
        }
    } catch (error) {
        logger.error("Failed to move alias forwarding after email change", error, { userId })
    }

    try {
        await syncStripeCustomerEmail(userId, previousEmail, newEmail)
    } catch (error) {
        logger.error("Failed to update Stripe customer email after email change", error, { userId })
    }

    // The previous inbox may belong to someone who never asked for this; tell
    // it where the account went so a hijack is noticed (deliver() logs failures).
    await sendEmailChangedNoticeEmail(previousEmail, newEmail)

    // The previous address is kept so support can verify who owned the account
    // before a disputed change.
    await audit({
        action: "user.email_change",
        actorId: userId,
        targetId: userId,
        metadata: { previousEmail, newEmail, forwarding },
    })
    trackServerEvent(userId, "account_email_changed", { forwarding })
}
