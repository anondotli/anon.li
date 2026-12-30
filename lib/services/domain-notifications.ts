import "server-only"

import { getOrgAdminEmails } from "@/lib/data/organization"
import { createLogger } from "@/lib/logger"

const logger = createLogger("DomainNotifications")

/**
 * Resolve who to notify about a domain event and send to each.
 * Org domains → the org's owners/admins (the creator may have left, and
 * `Domain.userId` is SET NULL on user deletion, so org notices must come from
 * membership — not the row's `user`). Personal domains → the owning user.
 * Never throws: returns the number of failures (for the cron's error tally), so
 * one that fails doesn't stop the notices after it.
 */
export async function notifyDomainOwners(
    domain: { id: string; domain: string; organizationId: string | null; user?: { email: string | null } | null },
    send: (email: string, domainName: string) => Promise<unknown>,
): Promise<number> {
    let recipients: string[]
    try {
        recipients = domain.organizationId
            ? await getOrgAdminEmails(domain.organizationId)
            : domain.user?.email
              ? [domain.user.email]
              : []
    } catch (error) {
        logger.error("Error looking up domain notification addresses", error, { domainId: domain.id })
        return 1
    }

    let failures = 0
    await Promise.allSettled(
        recipients.map(async (email) => {
            try {
                const result = await send(email, domain.domain)
                // The lib/email/send senders swallow errors and report them as
                // `{ success: false }` rather than throwing — count those too.
                if (isFailedSend(result)) {
                    failures++
                    logger.warn("Domain notification send failed", { domainId: domain.id })
                }
            } catch (error) {
                failures++
                logger.error("Error sending domain notification", error, { domainId: domain.id })
            }
        }),
    )
    return failures
}

function isFailedSend(result: unknown): boolean {
    return (
        typeof result === "object" &&
        result !== null &&
        "success" in result &&
        (result as { success: unknown }).success === false
    )
}
