import "server-only"

import { isWithinScope, type OwnerScope } from "@/lib/auth/ownership"
import { ForbiddenError, NotFoundError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import { deleteClaimedStorage, deletePendingDropFileAndReleaseQuota } from "@/lib/services/drop/storage"

/**
 * Abort a file upload that hasn't finished: release its quota reservation,
 * abort the multipart upload, and delete any object that already reached
 * storage. Aborting a file that no longer exists, or one that completed in
 * the meantime, is a successful no-op.
 *
 * `scope` is what authorizes the abort: the signed-in caller's active scope
 * (so an org context can't reach the same user's personal drops), the form
 * owner's scope for a form upload token, or null for a guest upload token,
 * which may only abort ownerless drops.
 */
export async function abortFileUpload(
    dropId: string,
    fileId: string,
    s3UploadId: string,
    scope: OwnerScope | null,
): Promise<void> {
    const file = await prisma.dropFile.findUnique({ where: { id: fileId }, include: { drop: true } })
    if (!file) return
    if (file.drop.id !== dropId) throw new NotFoundError("File not found")
    if (file.s3UploadId && s3UploadId !== file.s3UploadId)
        throw new ForbiddenError("Upload ID does not match this file")

    const allowed = scope
        ? isWithinScope(file.drop, scope)
        : file.drop.userId === null && file.drop.organizationId === null
    if (!allowed) throw new ForbiddenError("Not allowed to abort this upload")

    // Claim the still-pending row before touching storage. A finalizer that
    // already marked the file complete wins atomically.
    const claimed = await deletePendingDropFileAndReleaseQuota(fileId)
    if (!claimed) return

    // This also deletes the object: a multipart completion can reach storage
    // before its database update.
    await deleteClaimedStorage([claimed])
}
