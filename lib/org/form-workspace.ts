import "server-only"
import { prisma } from "@/lib/prisma"

export interface FormWorkspace {
    /** Null for the personal workspace, as in `setActive`. */
    organizationId: string | null
    name: string | null
}

/**
 * The workspace a form is in, for somebody who can open it there. Null for
 * everyone else, the same as for a form that doesn't exist. Form links, such as
 * the one in the "New response" email, don't say which workspace they need.
 */
export async function findFormWorkspace(formId: string, userId: string): Promise<FormWorkspace | null> {
    const form = await prisma.form.findFirst({
        where: {
            id: formId,
            deletedAt: null,
            OR: [{ organizationId: null, userId }, { organization: { members: { some: { userId } } } }],
        },
        select: { organization: { select: { id: true, name: true } } },
    })
    return form && { organizationId: form.organization?.id ?? null, name: form.organization?.name ?? null }
}
