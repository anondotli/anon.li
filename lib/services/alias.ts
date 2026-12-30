import "server-only"

import { randomBytes } from "crypto"

import { Prisma, type Alias, type Recipient } from "@prisma/client"
import { z } from "zod"

import { ErrorCodes } from "@/lib/api/response"
import { ownerWhere, assertCanManage, isWithinScope, type OwnerScope } from "@/lib/auth/ownership"
import { getPlanLimits, getEffectiveTier, assertOrgPlanActive, type UserSub } from "@/lib/billing/limits"
import { getAliasById, getAliases as dbGetAliases, countAliases as dbCountAliases } from "@/lib/data/alias"
import { getOrgLimitContext } from "@/lib/data/auth"
import { SHARED_ALIAS_DOMAINS } from "@/lib/data/domain"
import { getRecipientById, getDefaultRecipient, getRecipientByScopeAndEmail } from "@/lib/data/recipient"
import { getUserById, type UserWithSubscriptions } from "@/lib/data/user"
import {
    ValidationError,
    NotFoundError,
    ForbiddenError,
    ConflictError,
    UpgradeRequiredError,
    suggestedTierFor,
} from "@/lib/errors"
import { runSerializable } from "@/lib/infra/serializable"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { isReservedAddress, releaseReservedAddress, reserveDeletedAliases } from "@/lib/services/deleted-alias"
import { RecipientService } from "@/lib/services/recipient"
import { LOCAL_PART_PATTERN } from "@/lib/validations/alias"

const logger = createLogger("AliasService")

const RESERVED_ALIASES = new Set([
    "about",
    "abuse",
    "account",
    "accounts",
    "admin",
    "administrator",
    "api",
    "auth",
    "billing",
    "blog",
    "bounce",
    "careers",
    "compliance",
    "contact",
    "dev",
    "developer",
    "feedback",
    "hello",
    "help",
    "hi",
    "hostmaster",
    "hr",
    "info",
    "invoice",
    "it",
    "jobs",
    "legal",
    "login",
    "mail",
    "mailer-daemon",
    "marketing",
    "media",
    "news",
    "newsletter",
    "no-reply",
    "noc",
    "noreply",
    "office",
    "post",
    "postmaster",
    "press",
    "privacy",
    "register",
    "reply",
    "report",
    "root",
    "sales",
    "security",
    "signup",
    "staff",
    "status",
    "support",
    "sysadmin",
    "team",
    "terms",
    "verify",
    "webmaster",
    "welcome",
    "ceo",
    "cfo",
    "cio",
    "coo",
    "cto",
    "cmo",
    "ciso",
    "president",
    "vicepresident",
    "vp",
    "director",
    "manager",
    "management",
    "founder",
    "owner",
    "co-founder",
    "cofounder",
    "exec",
    "executive",
    "board",
    "investors",
    "shareholders",
    "accounting",
    "finance",
    "audit",
    "auditor",
    "payroll",
    "purchasing",
    "orders",
    "ordering",
    "logistics",
    "shipping",
    "returns",
    "refund",
    "refunds",
    "payments",
    "payment",
    "receipts",
    "recruit",
    "recruitment",
    "hiring",
    "talent",
    "people",
    "partners",
    "partnership",
    "affiliate",
    "affiliates",
    "franchise",
    "brand",
    "branding",
    "design",
    "ux",
    "ui",
    "app",
    "apps",
    "bot",
    "bots",
    "robot",
    "chatbot",
    "code",
    "git",
    "svn",
    "repo",
    "source",
    "computer",
    "server",
    "servers",
    "cloud",
    "network",
    "system",
    "systems",
    "database",
    "db",
    "sql",
    "data",
    "analytics",
    "metrics",
    "dns",
    "ftp",
    "http",
    "https",
    "imap",
    "pop",
    "smtp",
    "ssh",
    "ssl",
    "tls",
    "www",
    "web",
    "site",
    "website",
    "domain",
    "url",
    "maintenance",
    "ops",
    "operations",
    "engineering",
    "eng",
    "tech",
    "prod",
    "production",
    "stage",
    "staging",
    "test",
    "testing",
    "beta",
    "demo",
    "bug",
    "bugs",
    "error",
    "errors",
    "exception",
    "alert",
    "alerts",
    "notification",
    "notifications",
    "notify",
    "announce",
    "announcement",
    "announcements",
    "broadcast",
    "moderator",
    "mod",
    "moderation",
    "admin-security",
    "trust",
    "safety",
    "password",
    "passwords",
    "secret",
    "secrets",
    "credential",
    "credentials",
    "verify",
    "verification",
    "auth",
    "authentication",
    "authorize",
    "gdpr",
    "dpo",
    "ccpa",
    "lawyer",
    "attorney",
    "corporate",
    "unsubscribe",
    "optout",
    "remove",
    "delete",
    "all",
    "everyone",
    "everybody",
    "public",
    "user",
    "users",
    "username",
    "client",
    "clients",
    "guest",
    "guests",
    "customer",
    "member",
    "members",
    "unknown",
    "anonymous",
    "anon",
    "null",
    "none",
    "void",
    "undefined",
    "nan",
    "example",
    "sample",
    "foobar",
    "official",
    "service",
    "community",
    "forum",
    "forums",
    "group",
    "groups",
    "mailing",
    "list",
    "lists",
])

// Admin-managed additions (ReservedAlias table, edited in /admin/settings) are
// cached briefly so alias creation doesn't hit the DB for the list every time.
const RESERVED_ALIAS_CACHE_TTL_MS = 60_000
let reservedAliasCache: { aliases: Set<string>; expiresAt: number } | null = null

async function getAdminReservedAliases(): Promise<Set<string>> {
    const now = Date.now()
    if (reservedAliasCache && reservedAliasCache.expiresAt > now) {
        return reservedAliasCache.aliases
    }
    const rows = await prisma.reservedAlias.findMany({ select: { alias: true } })
    const aliases = new Set(rows.map((row) => row.alias.toLowerCase()))
    reservedAliasCache = { aliases, expiresAt: now + RESERVED_ALIAS_CACHE_TTL_MS }
    return aliases
}

/** Test hook: drop the cached admin reserved-alias list. */
export function clearReservedAliasCache() {
    reservedAliasCache = null
}

/**
 * Reserved local parts (role addresses like admin@, abuse@) only protect the
 * shared domains — on a user's own verified domain the user is the operator and
 * may claim any local part.
 */
async function isReservedLocalPart(localPart: string, domain: string): Promise<boolean> {
    if (!SHARED_ALIAS_DOMAINS.has(domain)) return false
    const normalized = localPart.toLowerCase()
    if (RESERVED_ALIASES.has(normalized)) return true
    return (await getAdminReservedAliases()).has(normalized)
}

/** Message for ErrorCodes.ORG_KEY_GENERATION_MISMATCH on alias metadata writes. */
const ORG_KEY_GENERATION_MISMATCH_MESSAGE = "Team encryption key changed — please retry"

type OrgKeyGenerationRows = Array<{ orgKeyGeneration: number }>

/**
 * Hold the org row from a SERIALIZABLE transaction. PostgreSQL already detects
 * a conflict between one of those and a key rotation, so a lock is enough; a
 * write would make two simultaneous alias creations in one team conflict.
 */
function lockOrgKeyGeneration(tx: Prisma.TransactionClient, organizationId: string) {
    return tx.$queryRaw<OrgKeyGenerationRows>`
        SELECT "org_key_generation" AS "orgKeyGeneration"
        FROM "organizations"
        WHERE "id" = ${organizationId}
        FOR UPDATE
    `
}

/**
 * Hold the org row from a READ COMMITTED transaction. This has to be a real
 * write: a rotation already waiting for the row took its snapshot before this
 * label existed, and PostgreSQL only makes it fail (and retry) if the row
 * changed. After a mere lock it would commit without re-encrypting the label.
 */
function touchOrgKeyGeneration(tx: Prisma.TransactionClient, organizationId: string) {
    return tx.$queryRaw<OrgKeyGenerationRows>`
        UPDATE "organizations"
        SET "org_key_generation" = "org_key_generation"
        WHERE "id" = ${organizationId}
        RETURNING "org_key_generation" AS "orgKeyGeneration"
    `
}

/**
 * Org alias labels/notes are encrypted with the team's org vault key. Before
 * storing new org ciphertext, hold the org row against a key rotation (see the
 * two functions above) and require the generation the client encrypted with to
 * be the current one — otherwise a stale cached key would write a label nobody
 * can ever decrypt. Mirrors the Form owner-key check in FormService.
 */
function assertCurrentOrgKeyGeneration(rows: OrgKeyGenerationRows, orgKeyGeneration: number | undefined) {
    const currentGeneration = rows[0]?.orgKeyGeneration ?? 0
    if (currentGeneration < 1) {
        throw new ValidationError("Team encryption key is not set up yet")
    }
    if (orgKeyGeneration !== currentGeneration) {
        throw new ConflictError(ORG_KEY_GENERATION_MISMATCH_MESSAGE, ErrorCodes.ORG_KEY_GENERATION_MISMATCH)
    }
}

/** Owner-facing refusal when re-enabling an alias an admin took down. */
const ALIAS_TAKEN_DOWN_MESSAGE =
    "This alias was disabled by anon.li for violating our terms of service and can't be re-enabled."

/** Owner-facing refusal when deleting one: it would come back clean if created again. */
const ALIAS_TAKEN_DOWN_DELETE_MESSAGE =
    "This alias was disabled by anon.li for violating our terms of service and can't be deleted."

const ALIAS_TAKEN_MESSAGE = "Alias already taken on this domain"

/**
 * Write an alias row; when the write re-enables it, the caller passes
 * `takenDownAt: null` in `where`, so a concurrent admin takedown can't be
 * undone — the conditional update matches nothing (P2025) → ForbiddenError.
 */
async function updateAliasRow(
    client: Pick<Prisma.TransactionClient, "alias">,
    args: Prisma.AliasUpdateArgs,
    reactivating: boolean,
) {
    try {
        return await client.alias.update(args)
    } catch (error) {
        if (reactivating && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
            throw new ForbiddenError(ALIAS_TAKEN_DOWN_MESSAGE)
        }
        throw error
    }
}

/** True when an org-scope write stores (non-null) alias metadata ciphertext. */
function writesOrgCiphertext(
    scope: OwnerScope,
    data: { encryptedLabel?: string | null; encryptedNote?: string | null },
): scope is OwnerScope & { organizationId: string } {
    return (
        scope.organizationId !== null &&
        (typeof data.encryptedLabel === "string" || typeof data.encryptedNote === "string")
    )
}

const createAliasSchema = z
    .object({
        localPart: z.string().optional(),
        domain: z.string().min(1, "Domain is required"),
        format: z.enum(["RANDOM", "CUSTOM"]).default("CUSTOM"),
        recipientId: z.string().optional(),
        recipientEmail: z.string().optional(),
    })
    .refine(
        (data) => {
            if (data.format === "CUSTOM" && !data.localPart) {
                return false
            }
            return true
        },
        {
            message: "Username is required for custom aliases",
            path: ["localPart"],
        },
    )

export class AliasService {
    static async getAliases(scope: OwnerScope, options?: { limit?: number; offset?: number }) {
        return await dbGetAliases(scope, options)
    }

    static async countAliases(scope: OwnerScope) {
        return await dbCountAliases(scope)
    }

    static async createAlias(
        scope: OwnerScope,
        data: {
            localPart?: string
            domain: string
            format?: "RANDOM" | "CUSTOM"
            recipientId?: string
            recipientEmail?: string
            recipientIds?: string[]
            encryptedLabel?: string | null
            encryptedNote?: string | null
            /** Required with org-scope ciphertext: the team key generation used. */
            orgKeyGeneration?: number
        },
    ) {
        const result = createAliasSchema.safeParse(data)
        if (!result.success) {
            const message = result.error.issues[0]?.message || "Validation failed"
            throw new ValidationError(message)
        }

        const { domain, format } = result.data
        let { localPart } = result.data

        const user = await this._validateUserAccess(scope.userId)

        // Limit values derive from the OWNING plan: in org scope from the org's
        // own subscription (Business), not the creating member's personal plan;
        // usage counts are already pooled across the org via ownerWhere(scope).
        const limitContext = scope.organizationId ? await getOrgLimitContext(scope.organizationId) : user

        // Purchase-first Teams: an unsubscribed org is a zero-capacity workspace.
        if (scope.organizationId) assertOrgPlanActive(limitContext, "aliases", "alias_random")

        // Resolve recipients: prefer recipientIds array, fall back to single recipientId/recipientEmail.
        // Recipient lookups are scope-aware (ownerWhere), so org scope resolves the org's shared recipients.
        const recipients = await this._resolveRecipients(
            scope,
            data.recipientIds,
            data.recipientId,
            data.recipientEmail,
        )

        // An account that has only used the API or MCP has no default recipient
        // yet: the dashboard creates it on the first visit.
        if (recipients.length === 0 && scope.organizationId === null && user.emailVerified) {
            const accountRecipient = await RecipientService.ensureDefaultRecipient(user.id, user.email)
            if (accountRecipient.verified) recipients.push(accountRecipient)
        }

        if (recipients.length === 0) {
            throw new ValidationError("No valid recipient available. Please add a recipient first.")
        }

        localPart = await this._generateOrValidateAlias(scope, user, limitContext, domain, format, localPart)

        if (!localPart) throw new ValidationError("Failed to generate alias")

        await this._validateDomainAccess(scope, domain)

        const email = `${localPart}@${domain}`

        // Serializable, so two requests at once can't both pass the checks below
        return await runSerializable(async (tx) => {
            if (writesOrgCiphertext(scope, data)) {
                assertCurrentOrgKeyGeneration(
                    await lockOrgKeyGeneration(tx, scope.organizationId),
                    data.orgKeyGeneration,
                )
            }

            const existing = await tx.alias.findUnique({ where: { email } })
            if (existing) {
                if (!(await this._isLeftByPreviousDomainOwner(tx, scope, existing))) {
                    throw new ConflictError(ALIAS_TAKEN_MESSAGE)
                }
                await tx.alias.delete({ where: { id: existing.id } })
            }
            if (SHARED_ALIAS_DOMAINS.has(domain) && !(await releaseReservedAddress(tx, scope, email))) {
                throw new ConflictError(ALIAS_TAKEN_MESSAGE)
            }

            // Re-check limits inside the transaction (counted within the owner scope;
            // limit values come from limitContext, which is the org plan in org scope).
            const currentCount = await tx.alias.count({
                where: { ...ownerWhere(scope), format },
            })
            const { random: randomLimit, custom: customLimit } = getPlanLimits(limitContext)
            const limit = format === "CUSTOM" ? customLimit : randomLimit
            if (limit !== -1 && currentCount >= limit) {
                const currentTier = getEffectiveTier(limitContext)
                throw new UpgradeRequiredError(
                    format === "CUSTOM"
                        ? `Custom alias limit reached (${limit}). Upgrade to add more.`
                        : `Random alias limit reached (${limit}). Upgrade to add more.`,
                    {
                        scope: format === "CUSTOM" ? "alias_custom" : "alias_random",
                        currentTier,
                        suggestedTier: suggestedTierFor(currentTier),
                        currentValue: currentCount,
                        limitValue: limit,
                    },
                )
            }

            let alias
            try {
                alias = await tx.alias.create({
                    data: {
                        email,
                        localPart,
                        domain,
                        userId: user.id,
                        organizationId: scope.organizationId,
                        // Legacy field: set to primary recipient for backward compat
                        recipientId: recipients[0]!.id,
                        format: format,
                        encryptedLabel: data.encryptedLabel || null,
                        encryptedNote: data.encryptedNote || null,
                    },
                })
            } catch (error) {
                // Backstop for a concurrent insert that slipped past the check above.
                if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
                    throw new ConflictError(ALIAS_TAKEN_MESSAGE)
                }
                throw error
            }

            // Create AliasRecipient join rows
            await tx.aliasRecipient.createMany({
                data: recipients.map((r, i) => ({
                    aliasId: alias.id,
                    recipientId: r.id,
                    ordinal: i,
                    isPrimary: i === 0,
                })),
            })

            return alias
        })
    }

    /**
     * After a custom domain changes hands, the previous owner's aliases stay
     * until cleanup deletes that claim days later. They no longer deliver, and
     * would block the new owner, who holds the only verified claim, from using
     * the same addresses. An alias taken down for abuse is never replaced.
     */
    private static async _isLeftByPreviousDomainOwner(
        tx: Prisma.TransactionClient,
        scope: OwnerScope,
        alias: Alias,
    ): Promise<boolean> {
        if (SHARED_ALIAS_DOMAINS.has(alias.domain) || alias.takenDownAt || isWithinScope(alias, scope)) return false
        const verifiedClaim = await tx.domain.findFirst({
            where: { domain: alias.domain, verified: true, ...ownerWhere(scope) },
            select: { id: true },
        })
        return verifiedClaim !== null
    }

    private static async _validateRecipient(
        scope: OwnerScope,
        recipientId?: string,
        recipientEmail?: string,
    ): Promise<Recipient | null> {
        // If recipientEmail is provided, resolve to a recipient by email within scope
        if (recipientEmail) {
            const recipient = await getRecipientByScopeAndEmail(scope, recipientEmail)
            if (!recipient) {
                throw new NotFoundError("Recipient not found")
            }
            if (!recipient.verified) {
                throw new ValidationError("Recipient email is not verified")
            }
            return recipient
        }

        // If recipientId is provided, validate it is within scope and verified
        if (recipientId) {
            const recipient = await getRecipientById(recipientId, scope)
            if (!recipient) {
                throw new NotFoundError("Recipient not found")
            }
            if (!recipient.verified) {
                throw new ValidationError("Recipient email is not verified")
            }
            return recipient
        }

        // If no recipientId, try to use the default recipient. The mail server
        // skips unverified recipients, so an alias on one would reject its mail.
        const defaultRecipient = await getDefaultRecipient(scope)
        return defaultRecipient?.verified ? defaultRecipient : null
    }

    private static async _validateUserAccess(userId: string) {
        const user = await getUserById(userId)
        if (!user) throw new NotFoundError("User not found")

        if (user.banned || user.banAliasCreation) {
            throw new ForbiddenError(
                user.banned
                    ? user.banReason || "Your account has been suspended."
                    : "Alias creation has been restricted for your account.",
            )
        }
        return user
    }

    private static async _validateDomainAccess(scope: OwnerScope, domain: string) {
        // anon.li is the main shared domain - always allowed
        if (domain === "anon.li") {
            return
        }

        // For custom domains, check ownership (personal or org) and verification.
        // Org members can use any domain the org has verified (Track D).
        const ownedDomain = await prisma.domain.findFirst({
            where: { domain, ...ownerWhere(scope) },
            select: { verified: true },
        })

        if (!ownedDomain) {
            throw new ForbiddenError("Domain not associated with this account")
        }
        if (!ownedDomain.verified) {
            throw new ValidationError("Domain not verified")
        }
    }

    private static async _generateOrValidateAlias(
        scope: OwnerScope,
        user: UserWithSubscriptions,
        limitContext: UserSub,
        domain: string,
        format: "RANDOM" | "CUSTOM",
        localPart?: string,
    ) {
        // Early-exit limit check (authoritative re-check is inside the create
        // transaction). Limits come from the OWNING plan (the org's in org
        // scope) and usage is a pooled DB count — never the member's own plan.
        const { random: randomLimit, custom: customLimit } = getPlanLimits(limitContext)
        const countFormat = (f: "RANDOM" | "CUSTOM") =>
            prisma.alias.count({ where: { ...ownerWhere(scope), format: f } })

        if (format === "CUSTOM") {
            // Validate Local Part Format
            // Must be lowercase alphanumeric with optional dots (not consecutive, not at start/end)
            // RFC 5321 compliant: no consecutive dots, no leading/trailing dots
            if (!localPart || !LOCAL_PART_PATTERN.test(localPart)) {
                throw new ValidationError(
                    "Username can only contain lowercase letters, numbers, and single dots (not at start/end)",
                )
            }

            // Length limits
            if (localPart.length > 64) {
                throw new ValidationError("Username must be 64 characters or less")
            }

            // Reserved Check (shared anon.li domains only)
            if (await isReservedLocalPart(localPart, domain)) {
                logger.info(`Reserved alias attempted`, { localPart, domain, userId: user.id })
                throw new ValidationError(`This alias is reserved: "${localPart}"`)
            }

            // Limit Check
            const currentCustomCount = customLimit === -1 ? 0 : await countFormat("CUSTOM")
            if (customLimit !== -1 && currentCustomCount >= customLimit) {
                const currentTier = getEffectiveTier(limitContext)
                throw new UpgradeRequiredError(`Custom alias limit reached (${customLimit}). Upgrade to add more.`, {
                    scope: "alias_custom",
                    currentTier,
                    suggestedTier: suggestedTierFor(currentTier),
                    currentValue: currentCustomCount,
                    limitValue: customLimit,
                })
            }
            return localPart
        } else {
            // RANDOM
            const currentRandomCount = randomLimit === -1 ? 0 : await countFormat("RANDOM")
            if (randomLimit !== -1 && currentRandomCount >= randomLimit) {
                const currentTier = getEffectiveTier(limitContext)
                throw new UpgradeRequiredError(`Random alias limit reached (${randomLimit}). Upgrade to add more.`, {
                    scope: "alias_random",
                    currentTier,
                    suggestedTier: suggestedTierFor(currentTier),
                    currentValue: currentRandomCount,
                    limitValue: randomLimit,
                })
            }

            // Generate Random Local Part
            let unique = false
            let attempts = 0
            let generatedPart = ""

            while (!unique && attempts < 10) {
                // Generate 10 char random string using CSPRNG with rejection sampling
                const charset = "abcdefghijklmnopqrstuvwxyz0123456789" // length 36
                const maxValid = 252 // largest multiple of 36 <= 256, avoids modulo bias
                const chars: string[] = []
                while (chars.length < 10) {
                    const bytes = randomBytes(10 - chars.length + 2) // request a few extra to reduce iterations
                    for (const b of bytes) {
                        if (b < maxValid && chars.length < 10) {
                            chars.push(charset[b % 36]!)
                        }
                    }
                }
                generatedPart = chars.join("")

                // Check uniqueness on this specific domain
                const email = `${generatedPart}@${domain}`
                const exists = await prisma.alias.findUnique({ where: { email } })
                if (!exists && !(await isReservedAddress(prisma, email))) unique = true
                attempts++
            }
            if (!unique) throw new ValidationError("Failed to generate unique alias")
            return generatedPart
        }
    }

    static async toggleAlias(scope: OwnerScope, aliasId: string) {
        const alias = await getAliasById(aliasId, scope)
        if (!alias) {
            throw new NotFoundError("Alias not found")
        }
        // Toggling a shared org alias's forwarding affects the team → admin+.
        assertCanManage(alias, scope)

        // Pausing is always allowed; re-enabling is refused while an admin
        // takedown is in force (conditional on takenDownAt in the write itself).
        const reactivating = !alias.active
        if (reactivating && alias.takenDownAt) {
            throw new ForbiddenError(ALIAS_TAKEN_DOWN_MESSAGE)
        }
        return await updateAliasRow(
            prisma,
            {
                where: reactivating ? { id: aliasId, takenDownAt: null } : { id: aliasId },
                data: { active: !alias.active },
            },
            reactivating,
        )
    }

    static async deleteAlias(scope: OwnerScope, aliasId: string) {
        const alias = await getAliasById(aliasId, scope)
        if (!alias) {
            throw new NotFoundError("Alias not found")
        }
        // Deleting a shared org alias is destructive for the team → admin+.
        assertCanManage(alias, scope)

        // The row carries the takedown marker, so deleting it and creating the
        // address again would undo the takedown.
        if (alias.takenDownAt) {
            throw new ForbiddenError(ALIAS_TAKEN_DOWN_DELETE_MESSAGE)
        }

        const where = { id: aliasId, ...ownerWhere(scope), takenDownAt: null }
        await prisma.$transaction(async (tx) => {
            await reserveDeletedAliases(tx, where)
            const { count } = await tx.alias.deleteMany({ where })
            // Nothing deleted: already gone, or taken down since the check above.
            if (count === 0 && (await tx.alias.findUnique({ where: { id: aliasId } }))) {
                throw new ForbiddenError(ALIAS_TAKEN_DOWN_DELETE_MESSAGE)
            }
        })
    }

    static async updateAlias(
        scope: OwnerScope,
        aliasId: string,
        data: {
            encryptedLabel?: string | null
            encryptedNote?: string | null
            clearLegacyLabel?: boolean
            clearLegacyNote?: boolean
            recipientId?: string
            recipientEmail?: string
            recipientIds?: string[]
            /** Idempotent set (not a toggle); applied atomically with the rest. */
            active?: boolean
            /** Required with org-scope ciphertext: the team key generation used. */
            orgKeyGeneration?: number
        },
    ) {
        const alias = await getAliasById(aliasId, scope)
        if (!alias) {
            throw new NotFoundError("Alias not found")
        }

        // Repointing a shared org alias's forwarding (or pausing it) affects the
        // whole team → admin+, matching toggleAlias/deleteAlias. Label/note
        // edits stay open to every member.
        // `active` only counts when it actually changes, so full-object PATCH
        // clients resending the current value can still edit labels as members.
        const changesActive = data.active !== undefined && data.active !== alias.active
        const changesRouting =
            data.recipientIds !== undefined ||
            data.recipientId !== undefined ||
            data.recipientEmail !== undefined ||
            changesActive
        if (changesRouting) {
            assertCanManage(alias, scope)
        }

        // Owners can't re-enable an alias an admin took down (see toggleAlias).
        const reactivating = changesActive && data.active === true
        if (reactivating && alias.takenDownAt) {
            throw new ForbiddenError(ALIAS_TAKEN_DOWN_MESSAGE)
        }

        // Forwarding targets, primary first; null leaves them as they are.
        let recipients: Recipient[] | null = null
        if (data.recipientIds !== undefined) {
            recipients = await this._validateRecipientIds(scope, data.recipientIds)
        } else if (data.recipientId !== undefined || data.recipientEmail !== undefined) {
            // Single recipient (backward compat)
            const recipient = await this._validateRecipient(scope, data.recipientId, data.recipientEmail)
            if (!recipient) {
                throw new ValidationError("Invalid recipient")
            }
            recipients = [recipient]
        }

        const update = {
            where: reactivating ? { id: aliasId, takenDownAt: null } : { id: aliasId },
            data: {
                // Legacy field: the primary recipient
                ...(recipients && { recipientId: recipients[0]!.id }),
                ...(changesActive && { active: data.active }),
                ...(data.encryptedLabel !== undefined && { encryptedLabel: data.encryptedLabel }),
                ...(data.encryptedNote !== undefined && { encryptedNote: data.encryptedNote }),
                ...(data.clearLegacyLabel && { legacyLabel: null }),
                ...(data.clearLegacyNote && { legacyNote: null }),
            },
        }

        const orgCiphertextScope = writesOrgCiphertext(scope, data) ? scope : null
        if (!recipients && !orgCiphertextScope) {
            return await updateAliasRow(prisma, update, reactivating)
        }
        return await prisma.$transaction(async (tx) => {
            if (orgCiphertextScope) {
                assertCurrentOrgKeyGeneration(
                    await touchOrgKeyGeneration(tx, orgCiphertextScope.organizationId),
                    data.orgKeyGeneration,
                )
            }
            if (recipients) {
                await tx.aliasRecipient.deleteMany({ where: { aliasId } })
                await tx.aliasRecipient.createMany({
                    data: recipients.map((r, i) => ({
                        aliasId,
                        recipientId: r.id,
                        ordinal: i,
                        isPrimary: i === 0,
                    })),
                })
            }
            return await updateAliasRow(tx, update, reactivating)
        })
    }

    /**
     * Resolve recipients from various input formats.
     * Priority: recipientIds array > single recipientId/email > default recipient.
     */
    private static async _resolveRecipients(
        scope: OwnerScope,
        recipientIds?: string[],
        recipientId?: string,
        recipientEmail?: string,
    ): Promise<Recipient[]> {
        // Multi-recipient path
        if (recipientIds && recipientIds.length > 0) {
            return this._validateRecipientIds(scope, recipientIds)
        }

        // Single-recipient path (backward compat)
        const recipient = await this._validateRecipient(scope, recipientId, recipientEmail)
        return recipient ? [recipient] : []
    }

    /**
     * Validate an array of recipient IDs: all must belong to the user and be verified.
     */
    private static async _validateRecipientIds(scope: OwnerScope, requestedIds: string[]): Promise<Recipient[]> {
        // Dedupe (keeping first-occurrence order): a repeated id would otherwise
        // hit the (aliasId, recipientId) unique index in createMany → 500.
        const recipientIds = [...new Set(requestedIds)]
        if (recipientIds.length === 0) {
            throw new ValidationError("At least one recipient is required")
        }

        // Enforce max recipients per alias based on the OWNING plan: in org scope
        // from the org's own subscription, else the acting user's.
        const limitContext = scope.organizationId
            ? await getOrgLimitContext(scope.organizationId)
            : await getUserById(scope.userId)
        if (!limitContext) throw new NotFoundError("User not found")
        const { recipientsPerAlias } = getPlanLimits(limitContext)
        if (recipientsPerAlias !== undefined && recipientIds.length > recipientsPerAlias) {
            const currentTier = getEffectiveTier(limitContext)
            throw new UpgradeRequiredError(`Maximum ${recipientsPerAlias} recipients per alias on your plan.`, {
                scope: "alias_recipients_per_alias",
                currentTier,
                suggestedTier: suggestedTierFor(currentTier),
                currentValue: recipientIds.length,
                limitValue: recipientsPerAlias,
            })
        }

        const recipients = await prisma.recipient.findMany({
            where: {
                id: { in: recipientIds },
                ...ownerWhere(scope),
            },
        })

        // Check all IDs were found
        const foundIds = new Set(recipients.map((r) => r.id))
        for (const id of recipientIds) {
            if (!foundIds.has(id)) {
                throw new NotFoundError(`Recipient not found: ${id}`)
            }
        }

        // Check all are verified
        for (const r of recipients) {
            if (!r.verified) {
                throw new ValidationError(`Recipient ${r.email} is not verified`)
            }
        }

        // Return in the order specified by recipientIds
        const recipientMap = new Map(recipients.map((r) => [r.id, r]))
        return recipientIds.map((id) => recipientMap.get(id)!)
    }
}
