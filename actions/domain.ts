"use server"

import { revalidatePath } from "next/cache"

import { runScopedAction, type ActionState } from "@/lib/api/safe-action"
import { rateLimit, getClientIp } from "@/lib/infra/rate-limit"
import { DomainService } from "@/lib/services/domain"
import { entityIdInput } from "@/lib/validations/id"

interface VerifyResult {
    verified: boolean
    ownershipVerified: boolean
    mxVerified: boolean
    spfVerified: boolean
    dkimVerified: boolean
    dnsVerified: boolean
}

export async function addDomainAction(domain: string): Promise<ActionState> {
    // Additional IP-based rate limit for domain squatting protection
    const clientIp = await getClientIp()
    const ipLimited = await rateLimit("domainCreate", clientIp)
    if (ipLimited) {
        return { error: "Too many requests. Please try again later." }
    }

    return runScopedAction({ rateLimitKey: "domainOps" }, async (_data, scope) => {
        await DomainService.createDomain(scope, domain)
        revalidatePath("/dashboard/domains")
    })
}

export async function verifyDomainAction(domainId: string): Promise<ActionState<VerifyResult>> {
    return runScopedAction(
        { schema: entityIdInput, data: { id: domainId }, rateLimitKey: "domainOps" },
        async ({ id }, scope): Promise<VerifyResult> => {
            const result = await DomainService.verifyDomain(scope, id)
            revalidatePath("/dashboard/domains")
            return result
        },
    )
}

export async function regenerateDkimAction(domainId: string): Promise<ActionState> {
    return runScopedAction(
        { schema: entityIdInput, data: { id: domainId }, rateLimitKey: "domainOps" },
        async ({ id }, scope) => {
            await DomainService.regenerateDkim(scope, id)
            revalidatePath("/dashboard/domains")
        },
    )
}

export async function deleteDomainAction(domainId: string): Promise<ActionState> {
    return runScopedAction(
        { schema: entityIdInput, data: { id: domainId }, rateLimitKey: "domainOps" },
        async ({ id }, scope) => {
            await DomainService.deleteDomain(scope, id)
            revalidatePath("/dashboard/domains")
        },
    )
}
