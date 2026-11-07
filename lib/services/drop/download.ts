import "server-only"

import { getPresignedDownloadUrl, LIMITED_DROP_PRESIGNED_URL_EXPIRES } from "@/lib/infra/storage"
import { prisma } from "@/lib/prisma"
import { resolveDownloadAccess } from "@/lib/services/drop/recipient"
import { DropService } from "@/lib/services/drop/service"

type PublicDropDownload = { error: string } | { downloadUrls: Record<string, string>; recipientId: string | null }

/**
 * Serve a whole-drop download from the public download page: verify the drop
 * is downloadable and the caller may access it, presign every file, then
 * atomically consume one download allowance. Visitor-facing refusals come back
 * as `{ error }`; unexpected failures throw.
 */
export async function preparePublicDropDownload(
    dropId: string,
    recipientToken: string | null,
): Promise<PublicDropDownload> {
    // Fetch drop and verify access before incrementing download count
    const drop = await prisma.drop.findUnique({
        where: { id: dropId },
        include: { files: { select: { id: true, storageKey: true } } },
    })

    if (!drop || drop.deletedAt) {
        return { error: "Drop not found" }
    }

    if (drop.takenDown) {
        return { error: "This drop has been removed due to a policy violation." }
    }

    if (drop.disabled) {
        return { error: "This link has been disabled by the owner." }
    }

    if (!drop.uploadComplete) {
        return { error: "This drop is not yet available." }
    }

    if (drop.maxDownloads && drop.downloads >= drop.maxDownloads) {
        return { error: "Download limit reached." }
    }

    if (drop.expiresAt && new Date() > drop.expiresAt) {
        return { error: "This drop has expired." }
    }

    // Per-recipient access gate (zero-knowledge: token gates ciphertext only).
    const access = await resolveDownloadAccess(dropId, drop.restrictToRecipients, recipientToken)
    if (!access.allowed) {
        return { error: "This drop is not available." }
    }
    // Presign the complete batch before consuming either allowance. These
    // URLs remain private to this process unless the atomic transaction below
    // succeeds, so storage/signing failures do not burn a download.
    const expiresIn =
        drop.maxDownloads != null || access.recipientId != null ? LIMITED_DROP_PRESIGNED_URL_EXPIRES : undefined
    const downloadUrls: Record<string, string> = {}
    for (const file of drop.files) {
        downloadUrls[file.id] = await getPresignedDownloadUrl(file.storageKey, expiresIn)
    }

    const incremented = await DropService.consumeDownload(dropId, access.recipientId)
    if (!incremented) {
        return { error: "Download limit reached." }
    }

    return { downloadUrls, recipientId: access.recipientId }
}
