import "server-only"

import type { Domain } from "@prisma/client"

import { ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { prisma } from "@/lib/prisma"

/** Domains within an owner scope (personal: the user's; org: the org's). */
export async function getDomains(scope: OwnerScope): Promise<Domain[]> {
    return await prisma.domain.findMany({
        where: ownerWhere(scope),
    })
}

/** Number of domains within an owner scope, verified or not (what the domain limit counts). */
export async function countDomains(scope: OwnerScope): Promise<number> {
    return await prisma.domain.count({ where: ownerWhere(scope) })
}
