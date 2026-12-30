import "server-only"

import { DAY_MS, REVOKED_DOMAIN_GRACE_DAYS } from "@/lib/constants"
import { resolveTxt } from "@/lib/email/dns-lookup"
import { ownershipTxtValue } from "@/lib/email/dns-records"
import { sendDomainDeletedEmail, sendDomainUnverifiedEmail } from "@/lib/email/send"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { notifyDomainOwners } from "@/lib/services/domain-notifications"

const logger = createLogger("CronDomains")
const STALE_CLEANUP_BATCH_SIZE = 100
const REVERIFICATION_BATCH_SIZE = 50
/** Never-verified claims are abandoned after this long. */
const NEVER_VERIFIED_TTL_MS = DAY_MS

export async function handleDomainsCron() {
    // Independent jobs: a failed cleanup must not skip the day's re-verification.
    const cleanupResults = await cleanupStaleDomains().catch((error: unknown) => {
        logger.error("Error cleaning up stale domains", error)
        return { deleted: 0, errors: 1 }
    })
    const reverifyResults = await reverifyActiveDomains()
    return { cleanup: cleanupResults, reverify: reverifyResults }
}

/**
 * Delete abandoned domain claims and domains whose verification was revoked and
 * never restored. Two distinct populations:
 * - never verified (`unverifiedAt` null): removed 24h after creation;
 * - previously verified, then revoked (`unverifiedAt` set): removed only after
 *   REVOKED_DOMAIN_GRACE_DAYS, giving the owner time to act on the
 *   "verification lost" email before the domain and its aliases disappear.
 * Each domain's aliases (Alias.domain is a plain string, not an FK) are deleted
 * in the same transaction, scoped to the domain's owner — matching
 * DomainService.deleteDomain.
 */
export async function cleanupStaleDomains() {
    const results = { deleted: 0, errors: 0 }
    const now = Date.now()
    const neverVerifiedThreshold = new Date(now - NEVER_VERIFIED_TTL_MS)
    const revokedThreshold = new Date(now - REVOKED_DOMAIN_GRACE_DAYS * DAY_MS)

    const staleDomains = await prisma.domain.findMany({
        where: {
            verified: false,
            OR: [
                { unverifiedAt: null, createdAt: { lt: neverVerifiedThreshold } },
                { unverifiedAt: { lt: revokedThreshold } },
            ],
        },
        include: { user: { select: { email: true } } },
        orderBy: { createdAt: "asc" },
        take: STALE_CLEANUP_BATCH_SIZE,
    })

    if (staleDomains.length === 0) return results

    const deletedDomains: typeof staleDomains = []
    for (const domain of staleDomains) {
        try {
            const removed = await prisma.$transaction(async (tx) => {
                // Guard on `verified: false` so a domain re-verified since the
                // select above is neither deleted nor stripped of its aliases.
                const { count } = await tx.domain.deleteMany({
                    where: { id: domain.id, verified: false },
                })
                if (count === 0) return false

                await tx.alias.deleteMany({
                    where: domain.organizationId
                        ? { domain: domain.domain, organizationId: domain.organizationId }
                        : { domain: domain.domain, userId: domain.userId, organizationId: null },
                })
                return true
            })
            if (removed) {
                results.deleted++
                deletedDomains.push(domain)
            }
        } catch (error) {
            logger.error("Error deleting stale domain", error, { domainId: domain.id })
            results.errors++
        }
    }

    // Keep outbound email concurrency bounded. Bursting a large stale-domain
    // batch at Resend can trip provider rate limits and turn a successful DB
    // cleanup into a wall of failed notifications.
    for (const domain of deletedDomains) {
        results.errors += await notifyDomainOwners(domain, sendDomainDeletedEmail)
    }

    return results
}

export async function reverifyActiveDomains() {
    const results = { checked: 0, revoked: 0, errors: 0 }

    const activeDomainCount = await prisma.domain.count({ where: { verified: true } })
    if (activeDomainCount === 0) return results

    // Rotate through deterministic pages so `take: 50` does not re-check the
    // same first 50 rows forever once the project grows beyond one batch.
    const pageCount = Math.ceil(activeDomainCount / REVERIFICATION_BATCH_SIZE)
    const epochDay = Math.floor(Date.now() / DAY_MS)
    const page = epochDay % pageCount

    const activeDomains = await prisma.domain.findMany({
        where: { verified: true },
        include: { user: { select: { email: true } } },
        orderBy: { id: "asc" },
        skip: page * REVERIFICATION_BATCH_SIZE,
        take: REVERIFICATION_BATCH_SIZE,
    })

    for (const domain of activeDomains) {
        results.checked++
        try {
            const isVerified = await verifyDomainOwnership(domain.domain, domain.verificationToken)

            if (!isVerified) {
                await prisma.domain.update({
                    where: { id: domain.id },
                    data: {
                        verified: false,
                        ownershipVerified: false,
                        // Starts the cleanup grace period (see cleanupStaleDomains).
                        unverifiedAt: new Date(),
                    },
                })
                results.revoked++

                results.errors += await notifyDomainOwners(domain, sendDomainUnverifiedEmail)
            }
        } catch (error) {
            logger.error("Error re-verifying domain", error, { domainId: domain.id })
            results.errors++
        }
    }

    return results
}

async function verifyDomainOwnership(domain: string, token: string): Promise<boolean> {
    // An inconclusive lookup throws, which the caller counts as an error
    // instead of revoking a valid domain.
    const txtRecords = await resolveTxt(domain)
    const expectedOwnershipTxt = ownershipTxtValue(token)

    return txtRecords.some((record) => {
        const txt = Array.isArray(record) ? record.join("") : record
        return txt === expectedOwnershipTxt
    })
}
