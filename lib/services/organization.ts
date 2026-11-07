import "server-only"

import { getAuthUserState } from "@/lib/data/auth"
import { ValidationError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/services/audit"

/**
 * Turn org-wide two-factor enforcement on or off and record the audit entry.
 * Refuses to enable it until the acting owner has 2FA enrolled themselves —
 * otherwise they'd immediately lock themselves out of their own team.
 */
export async function setOrganizationEnforce2FA(
    organizationId: string,
    actorId: string,
    enforce2FA: boolean,
): Promise<void> {
    if (enforce2FA) {
        const me = await getAuthUserState(actorId)
        if (!me?.twoFactorEnabled) {
            throw new ValidationError(
                "Enable two-factor authentication on your own account before requiring it for the team.",
            )
        }
    }

    await prisma.organization.update({
        where: { id: organizationId },
        data: { enforce2FA },
    })

    void audit({
        action: enforce2FA ? "org.security.enforce_2fa_on" : "org.security.enforce_2fa_off",
        actorId,
        organizationId,
    })
}
