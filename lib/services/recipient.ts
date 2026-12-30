import "server-only"

import { randomBytes } from "crypto"

import { Prisma, type Recipient } from "@prisma/client"
import * as openpgp from "openpgp"
import { z } from "zod"

import { ownerWhere, personalScope, assertCanManage, type OwnerScope } from "@/lib/auth/ownership"
import { getRecipientLimit, assertOrgPlanActive, getEffectiveTier } from "@/lib/billing/limits"
import { DAY_MS } from "@/lib/constants"
import { getOrgLimitContext } from "@/lib/data/auth"
import { isAnonliMailAddress } from "@/lib/data/domain"
import {
    getRecipientsWithAliasCount,
    getVerifiedRecipients as dbGetVerifiedRecipients,
    getRecipientById,
    getRecipientByIdWithAliasCount,
    getRecipientByVerificationToken,
    getDefaultRecipient,
} from "@/lib/data/recipient"
import { getUserById } from "@/lib/data/user"
import { sendRecipientVerificationEmail } from "@/lib/email/send"
import {
    NotFoundError,
    ValidationError,
    ConflictError,
    ServiceUnavailableError,
    UpgradeRequiredError,
    suggestedTierFor,
} from "@/lib/errors"
import { runSerializable } from "@/lib/infra/serializable"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"

/** Error code for an expired recipient-verification link. */
export const RECIPIENT_TOKEN_EXPIRED = "RECIPIENT_TOKEN_EXPIRED"

const logger = createLogger("RecipientService")

const emailSchema = z.string().email("Invalid email address").max(254, "Email too long")

const pgpKeySchema = z.object({
    publicKey: z
        .string()
        .min(1, "Public key is required")
        .includes("BEGIN PGP PUBLIC KEY BLOCK", { message: "Invalid PGP Key format" }),
    name: z.string().max(100, "Key name too long").optional(),
})

const UNSUPPORTED_PGP_KEY_MESSAGE =
    "This type of PGP key isn't supported yet (post-quantum keys, for example). Please use an RSA or ECC (Curve25519) key."

/**
 * Whether the key has parts OpenPGP.js doesn't implement, such as post-quantum
 * algorithms. It skips those by default, which leaves a valid key looking
 * malformed or without an encryption key; in strict mode it reports them.
 */
async function usesUnsupportedPgpFeatures(armoredKey: string): Promise<boolean> {
    try {
        await openpgp.readKey({ armoredKey, config: { ignoreUnsupportedPackets: false } })
        return false
    } catch (error) {
        return error instanceof Error && error.name === "UnsupportedError"
    }
}

export class RecipientService {
    /**
     * Get all recipients within a scope with alias counts.
     */
    static async getRecipients(scope: OwnerScope) {
        return await getRecipientsWithAliasCount(scope)
    }

    /**
     * Get only verified recipients (for alias creation dropdown).
     */
    static async getVerifiedRecipients(scope: OwnerScope) {
        return await dbGetVerifiedRecipients(scope)
    }

    /**
     * Get recipient by ID with permission check.
     */
    static async getRecipient(scope: OwnerScope, recipientId: string) {
        const recipient = await getRecipientByIdWithAliasCount(recipientId, scope)
        if (!recipient) {
            throw new NotFoundError("Recipient not found")
        }
        return recipient
    }

    /**
     * Add a new recipient and send verification email.
     */
    static async addRecipient(scope: OwnerScope, email: string) {
        // Validate email
        const result = emailSchema.safeParse(email)
        if (!result.success) {
            const message = result.error.issues[0]?.message || "Validation failed"
            throw new ValidationError(message)
        }

        const normalizedEmail = email.toLowerCase().trim()

        // Block alias domains (shared or anyone's verified custom domain) to
        // prevent forwarding loops.
        if (await isAnonliMailAddress(normalizedEmail)) {
            throw new ValidationError("Cannot use an alias domain as a recipient — this would create a forwarding loop")
        }

        // Resolve the plan that governs the recipient limit. In org scope this is
        // the org's own plan (Business), not the creating member's personal plan;
        // the count is already pooled across the org via ownerWhere(scope).
        const user = await getUserById(scope.userId)
        if (!user) {
            throw new NotFoundError("User not found")
        }
        const limitContext = scope.organizationId ? await getOrgLimitContext(scope.organizationId) : user

        // Purchase-first Teams: an unsubscribed org is a zero-capacity workspace.
        if (scope.organizationId) assertOrgPlanActive(limitContext, "recipients", "alias_recipients")

        // Generate verification token before the transaction
        const verificationToken = randomBytes(32).toString("hex")
        const verificationExpiry = new Date(Date.now() + DAY_MS) // 24 hours

        // Use a serializable transaction to prevent TOCTOU race on the recipient limit
        const recipient = await runSerializable(async (tx) => {
            const existing = await tx.recipient.findFirst({
                where: { ...ownerWhere(scope), email: normalizedEmail },
            })
            if (existing) {
                throw new ConflictError("This email is already in your recipients list")
            }

            const currentCount = await tx.recipient.count({ where: ownerWhere(scope) })
            const limit = getRecipientLimit(limitContext)
            if (currentCount >= limit) {
                // A plan limit, not bad input: 402 UPGRADE_REQUIRED (REST) /
                // UPGRADE_REQUIRED (MCP), like the alias and domain limits.
                const currentTier = getEffectiveTier(limitContext)
                throw new UpgradeRequiredError(`Recipient limit reached (${limit}). Upgrade to add more.`, {
                    scope: "alias_recipients",
                    currentTier,
                    suggestedTier: suggestedTierFor(currentTier),
                    currentValue: currentCount,
                    limitValue: limit,
                })
            }

            try {
                return await tx.recipient.create({
                    data: {
                        userId: scope.userId,
                        organizationId: scope.organizationId,
                        email: normalizedEmail,
                        verified: false,
                        isDefault: false,
                        verificationToken,
                        verificationExpiry,
                    },
                })
            } catch (error) {
                // Backstop for a concurrent insert that slipped past the check above.
                if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
                    throw new ConflictError("This email is already in your recipients list")
                }
                throw error
            }
        })

        // Send verification email. The helper reports failure via
        // `{ success: false }` rather than throwing, so check both paths.
        let sent = false
        try {
            const result = await sendRecipientVerificationEmail(normalizedEmail, verificationToken)
            sent = result.success
        } catch (error) {
            logger.error("Failed to send verification email", error)
        }
        if (!sent) {
            // Roll back so the user can retry instead of being stuck with an
            // unverifiable pending recipient.
            await deleteRecipientById(recipient.id, scope)
            throw new ServiceUnavailableError("Failed to send verification email. Please try again.")
        }

        return recipient
    }

    /**
     * Resend verification email for a pending recipient.
     */
    static async resendVerification(scope: OwnerScope, recipientId: string) {
        const recipient = await getRecipientById(recipientId, scope)
        if (!recipient) {
            throw new NotFoundError("Recipient not found")
        }

        if (recipient.verified) {
            throw new ValidationError("Recipient is already verified")
        }

        // Generate new verification token
        const verificationToken = randomBytes(32).toString("hex")
        const verificationExpiry = new Date(Date.now() + DAY_MS) // 24 hours

        await updateRecipient(recipientId, scope, {
            verificationToken,
            verificationExpiry,
        })

        // Send verification email; surface delivery failure to the caller.
        const result = await sendRecipientVerificationEmail(recipient.email, verificationToken)
        if (!result.success) {
            throw new ServiceUnavailableError("Failed to send verification email. Please try again.")
        }

        return { success: true }
    }

    /**
     * Verify a recipient using the verification token (token is the capability).
     */
    static async verifyByToken(token: string) {
        const recipient = await getRecipientByVerificationToken(token)

        if (!recipient) {
            throw new NotFoundError("Invalid verification token")
        }

        if (recipient.verified) {
            return { alreadyVerified: true, recipient }
        }

        if (recipient.verificationExpiry && recipient.verificationExpiry < new Date()) {
            throw new ValidationError(
                "Verification link has expired. Please request a new one.",
                RECIPIENT_TOKEN_EXPIRED,
            )
        }

        const verified = await verifyRecipient(recipient.id)
        return { alreadyVerified: false, recipient: verified }
    }

    /**
     * Delete a recipient.
     */
    static async deleteRecipient(scope: OwnerScope, recipientId: string) {
        const recipient = await getRecipientByIdWithAliasCount(recipientId, scope)
        if (!recipient) {
            throw new NotFoundError("Recipient not found")
        }
        // Deleting a shared org recipient is destructive for the team → admin+.
        assertCanManage(recipient, scope)

        // Cannot delete default recipient
        if (recipient.isDefault) {
            throw new ValidationError("Cannot delete your default recipient. Set another as default first.")
        }

        // Cannot delete if has active aliases
        if (recipient._count.aliases > 0) {
            throw new ValidationError(
                `Cannot delete recipient with ${recipient._count.aliases} active alias(es). Remove or reassign them first.`,
            )
        }

        // Re-checked in the delete itself: its forwarding rows cascade, so an
        // alias routed here since the read above would lose this recipient.
        const { count } = await prisma.recipient.deleteMany({
            where: {
                id: recipientId,
                ...ownerWhere(scope),
                isDefault: false,
                aliasRecipients: { none: {} },
                // Aliases without forwarding rows still use their own recipientId.
                aliases: { none: { aliasRecipients: { none: {} } } },
            },
        })
        if (count === 0) {
            throw new ValidationError("This recipient is now in use. Remove or reassign its aliases first.")
        }
    }

    /**
     * Set a recipient as the default.
     */
    static async setAsDefault(scope: OwnerScope, recipientId: string) {
        const recipient = await getRecipientById(recipientId, scope)
        if (!recipient) {
            throw new NotFoundError("Recipient not found")
        }
        // The org default is where new team aliases forward by default → admin+.
        assertCanManage(recipient, scope)

        if (!recipient.verified) {
            throw new ValidationError("Cannot set an unverified recipient as default")
        }

        return await setDefaultRecipient(scope, recipientId)
    }

    /**
     * Set PGP key for a recipient.
     */
    static async setPgpKey(scope: OwnerScope, recipientId: string, publicKey: string, name?: string) {
        const recipient = await getRecipientById(recipientId, scope)
        if (!recipient) {
            throw new NotFoundError("Recipient not found")
        }
        // Changing a shared org recipient's encryption key affects mail for the
        // whole team (a wrong key makes forwarded mail unreadable) → admin+.
        assertCanManage(recipient, scope)

        // Validate PGP key
        const result = pgpKeySchema.safeParse({ publicKey, name })
        if (!result.success) {
            const message = result.error.issues[0]?.message || "Validation failed"
            throw new ValidationError(message)
        }

        // Parse and validate the key with openpgp
        let key
        try {
            key = await openpgp.readKey({ armoredKey: publicKey })
        } catch {
            throw new ValidationError(
                (await usesUnsupportedPgpFeatures(publicKey))
                    ? UNSUPPORTED_PGP_KEY_MESSAGE
                    : "Invalid PGP key format. Please paste a valid ASCII-armored public key.",
            )
        }

        // The mail server forwards unencrypted when encrypting fails, so a key
        // that parses but can't encrypt must never be saved.
        try {
            await key.getEncryptionKey()
        } catch {
            throw new ValidationError(
                (await usesUnsupportedPgpFeatures(publicKey))
                    ? UNSUPPORTED_PGP_KEY_MESSAGE
                    : "This PGP key can't be used for encryption. It may be expired, revoked or meant only for signing.",
            )
        }

        const fingerprint = key.getFingerprint()

        // The updateMany call returns a count, so we need to fetch the updated recipient to return it
        await updateRecipientPgpKey(recipientId, scope, {
            pgpPublicKey: publicKey,
            pgpFingerprint: fingerprint,
            pgpKeyName: name || null,
        })

        const updatedRecipient = await getRecipientById(recipientId, scope)
        if (!updatedRecipient) {
            throw new NotFoundError("Recipient not found after update")
        }

        return updatedRecipient
    }

    /**
     * Remove PGP key from a recipient.
     */
    static async removePgpKey(scope: OwnerScope, recipientId: string) {
        const recipient = await getRecipientById(recipientId, scope)
        if (!recipient) {
            throw new NotFoundError("Recipient not found")
        }
        // Removing it would silently downgrade the team's mail to plaintext → admin+.
        assertCanManage(recipient, scope)

        // The subject option belongs to the key: a key added later starts with
        // it off again instead of silently inheriting it.
        await updateRecipientPgpKey(recipientId, scope, {
            pgpPublicKey: null,
            pgpFingerprint: null,
            pgpKeyName: null,
            pgpEncryptSubject: false,
        })

        return { success: true }
    }

    /**
     * Turn subject encryption on or off for a recipient's encrypted forwards.
     * The mail server only applies it while the recipient has a PGP key.
     */
    static async setPgpEncryptSubject(scope: OwnerScope, recipientId: string, enabled: boolean) {
        const recipient = await getRecipientById(recipientId, scope)
        if (!recipient) {
            throw new NotFoundError("Recipient not found")
        }
        // Shared org recipient: it changes what the whole team's inbox shows → admin+.
        assertCanManage(recipient, scope)

        if (enabled && !recipient.pgpPublicKey) {
            throw new ValidationError("Add a PGP key to this recipient before encrypting the subject")
        }

        await updateRecipient(recipientId, scope, { pgpEncryptSubject: enabled })
    }

    /**
     * Ensure user has a default recipient: their own account address, which
     * needs no verification email. Called wherever one is first needed.
     * Only sets a default if none exists - does NOT override user's choice.
     */
    static async ensureDefaultRecipient(userId: string, userEmail: string) {
        const scope = personalScope(userId)
        const email = userEmail.toLowerCase()
        const existingDefault = await getDefaultRecipient(scope)
        // An unverified default that is the account address gets verified below.
        if (existingDefault && (existingDefault.verified || existingDefault.email !== email)) {
            return existingDefault
        }

        // Serializable, because no unique index covers personal recipients: two
        // first requests at once would each create a default.
        return await runSerializable(async (tx) => {
            const currentDefault = await tx.recipient.findFirst({ where: { ...ownerWhere(scope), isDefault: true } })
            if (currentDefault && currentDefault.email !== email) return currentDefault

            const existing = await tx.recipient.findFirst({ where: { ...ownerWhere(scope), email } })
            if (existing) {
                return await tx.recipient.update({
                    where: { id: existing.id },
                    data: { ...NOW_VERIFIED, isDefault: true },
                })
            }
            return await tx.recipient.create({ data: { userId, email, verified: true, isDefault: true } })
        })
    }
}

// ─── Writes ───────────────────────────────────────────────────────────────

type RecipientUpdate = Pick<
    Prisma.RecipientUpdateManyMutationInput,
    "verificationToken" | "verificationExpiry" | "pgpPublicKey" | "pgpFingerprint" | "pgpKeyName" | "pgpEncryptSubject"
>

function updateRecipient(id: string, scope: OwnerScope, data: RecipientUpdate) {
    return prisma.recipient.updateMany({ where: { id, ...ownerWhere(scope) }, data })
}

function updateRecipientPgpKey(
    id: string,
    scope: OwnerScope,
    key: {
        pgpPublicKey: string | null
        pgpFingerprint: string | null
        pgpKeyName: string | null
        pgpEncryptSubject?: boolean
    },
) {
    return updateRecipient(id, scope, key)
}

/** Make one recipient the scope's default, atomically clearing the previous one. */
async function setDefaultRecipient(scope: OwnerScope, recipientId: string): Promise<Recipient> {
    const [, recipient] = await prisma.$transaction([
        prisma.recipient.updateMany({ where: { ...ownerWhere(scope), isDefault: true }, data: { isDefault: false } }),
        prisma.recipient.update({ where: { id: recipientId }, data: { isDefault: true } }),
    ])
    return recipient
}

function deleteRecipientById(id: string, scope: OwnerScope) {
    return prisma.recipient.deleteMany({ where: { id, ...ownerWhere(scope) } })
}

/**
 * The token stays, so opening the emailed link again answers "already verified"
 * instead of "invalid". It can't do anything else on a verified recipient.
 */
const NOW_VERIFIED = { verified: true, verificationExpiry: null }

/** Mark a recipient verified by id (from a verified token lookup). */
function verifyRecipient(id: string) {
    return prisma.recipient.update({ where: { id }, data: NOW_VERIFIED })
}
