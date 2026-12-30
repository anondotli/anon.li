import "server-only"

import { orgScope, personalScope, type OwnerScope } from "@/lib/auth/ownership"
import { isOrgRole } from "@/lib/auth/permissions"
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import { DropService } from "@/lib/services/drop/service"
import { FORM_UPLOAD_TOKEN_TTL_MS, issueUploadToken } from "@/lib/services/drop/upload-token"

import { FormService } from "./service"
import { validateFormUploadManifest } from "./upload"

/**
 * Form attachment staging. A submitter's files go into a staging Drop owned by
 * the form's owner (personal or team), written through an upload token bound
 * to that one Drop and form. The Drop stays private until the submission that
 * consumes the token is recorded.
 */

/**
 * Uploads in flight per form; bounds what one form's visitors can reserve. An
 * abandoned upload holds its slot until its token expires, so this has to leave
 * room for respondents who close the page part-way.
 */
const MAX_LIVE_FORM_STAGING_DROPS = 50

/**
 * Cheap check before bot verification: the form exists, isn't taken down,
 * and is open for file uploads. stageFormUpload checks everything again.
 */
export async function assertFormOpenForUploads(formId: string): Promise<void> {
    const form = await FormService.getPublicForm(formId)
    if (!form.allowFileUploads) throw new ForbiddenError("This form does not accept file uploads")
    if (!form.active) throw new ForbiddenError("Form is closed")
    if (form.closesAt && form.closesAt.getTime() < Date.now()) throw new ForbiddenError("Form has closed")
}

/**
 * The scope a form's attachments are stored under. Team forms store under the
 * team, attributed to the form's creator while they're still a member, else
 * to the earliest owner, admin, or member.
 */
async function resolveUploadOwner(formId: string): Promise<OwnerScope> {
    const form = await prisma.form.findUnique({
        where: { id: formId },
        select: { userId: true, organizationId: true },
    })
    if (form?.organizationId) {
        const members = await prisma.member.findMany({
            where: { organizationId: form.organizationId },
            select: { userId: true, role: true, createdAt: true },
            orderBy: { createdAt: "asc" },
        })
        const member =
            members.find((candidate) => candidate.userId === form.userId) ??
            members.find((candidate) => candidate.role === "owner") ??
            members.find((candidate) => candidate.role === "admin") ??
            members[0]
        if (member && isOrgRole(member.role)) return orgScope(member.userId, form.organizationId, member.role)
    } else if (form?.userId) {
        return personalScope(form.userId)
    }
    throw new NotFoundError("Form owner missing")
}

interface FormUploadRequest {
    iv: string
    files: { fieldId: string; size: number; mimeType: string }[]
    /** Days until the staging Drop expires (default 1). */
    expiry?: number
    /** Proof of the form password, for password-protected forms. */
    customKeyProof?: string
}

/**
 * Open a staging Drop for a submission's attachments and return the upload
 * token that may write to it. The raw token is returned once; only its hash
 * is stored.
 */
export async function stageFormUpload(formId: string, request: FormUploadRequest) {
    const ownerScope = await resolveUploadOwner(formId)
    await FormService.assertAcceptingSubmissions(formId, request.customKeyProof, { fileUpload: true })
    await validateFormUploadManifest(formId, request.files)

    const liveStaging = await prisma.uploadToken.count({ where: { formId, expiresAt: { gt: new Date() } } })
    if (liveStaging >= MAX_LIVE_FORM_STAGING_DROPS) {
        throw new ValidationError("This form has too many file uploads in progress. Please try again later.")
    }

    const drop = await DropService.createDrop(ownerScope, {
        iv: request.iv,
        fileCount: request.files.length,
        expiry: request.expiry ?? 1,
    })

    try {
        // Bind the token and the Drop to this form, so the Drop stays private
        // staging and cleanup can attribute abandoned uploads to the form.
        const uploadToken = await issueUploadToken(drop.dropId, FORM_UPLOAD_TOKEN_TTL_MS)
        const [staged, bound] = await prisma.$transaction([
            prisma.drop.updateMany({ where: { id: drop.dropId, deletedAt: null }, data: { formStagingId: formId } }),
            prisma.uploadToken.updateMany({ where: { dropId: drop.dropId }, data: { formId } }),
        ])
        if (staged.count !== 1 || bound.count !== 1) throw new Error("Unable to bind form upload token")
        return { dropId: drop.dropId, uploadToken, expiresAt: drop.expiresAt }
    } catch (error) {
        await DropService.deleteDrop(drop.dropId, ownerScope).catch(() => undefined)
        throw error
    }
}
