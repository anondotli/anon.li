import "server-only"

import type { Prisma } from "@prisma/client"

import { ownerWhere, type OwnerScope } from "@/lib/auth/ownership"
import { prisma } from "@/lib/prisma"

/**
 * Owner-visible standalone drops in a scope. Form attachments are managed from
 * their response, not as standalone shares, so both staging and submitted
 * attachment drops are hidden (and cannot be deleted out from under a
 * submission from the drop dashboard).
 */
export function standaloneDropWhere(scope: OwnerScope) {
    return {
        ...ownerWhere(scope),
        deletedAt: null,
        formSubmission: null,
        formStagingId: null,
        uploadTokens: { none: { formId: { not: null } } },
    } satisfies Prisma.DropWhereInput
}

/**
 * Every completed standalone drop in a scope for the drop dashboard, newest
 * first, with only its completed files. Same visibility rules as
 * DropService.listDrops (form attachment and staging drops belong to their
 * submission), but unpaginated and limited to fully uploaded drops/files.
 */
export async function getDashboardDrops(scope: OwnerScope) {
    return await prisma.drop.findMany({
        where: {
            ...standaloneDropWhere(scope),
            uploadComplete: true,
        },
        orderBy: { createdAt: "desc" },
        include: {
            files: {
                where: { uploadComplete: true },
                select: {
                    id: true,
                    encryptedName: true,
                    size: true,
                    mimeType: true,
                    iv: true,
                },
            },
        },
    })
}
