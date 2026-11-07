"use server"

import { z } from "zod"

import { runScopedAction, type ActionState } from "@/lib/api/safe-action"
import { isOrgScope } from "@/lib/auth/ownership"
import { setOrganizationEnforce2FA } from "@/lib/services/organization"

const schema = z.object({ enforce2FA: z.boolean() })

/**
 * Toggle org-wide two-factor enforcement (owner-only). When enabled, every member
 * must have 2FA verified to act in the org context (enforced in
 * lib/auth/access-policy.ts via safe-action + route-policy). Guarded so an owner can't
 * enable it without first enrolling 2FA themselves — otherwise they'd immediately
 * lock themselves out of their own team.
 */
export async function setOrgEnforce2FA(input: z.infer<typeof schema>): Promise<ActionState> {
    return runScopedAction<z.infer<typeof schema>, { enforce2FA: boolean }>(
        { schema, data: input, minRole: "owner" },
        async (validated, scope) => {
            // minRole guarantees org context; narrow it so organizationId is a string.
            if (!isOrgScope(scope)) throw new Error("Organization context required")

            await setOrganizationEnforce2FA(scope.organizationId, scope.userId, validated.enforce2FA)

            return { enforce2FA: validated.enforce2FA }
        },
    )
}
