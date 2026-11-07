import "server-only"

import { DROP_ACCESS_SELECT, dropUnavailableReason, type DropUnavailableReason } from "@/lib/drop/availability"
import { getPresignedDownloadUrl, LIMITED_DROP_PRESIGNED_URL_EXPIRES } from "@/lib/infra/storage"
import { prisma } from "@/lib/prisma"
import { resolveDownloadAccess } from "@/lib/services/drop/recipient"
import { DropService } from "@/lib/services/drop/service"

/**
 * Public Drop downloads. Whether a Drop may be downloaded at all is decided
 * by dropUnavailableReason (lib/drop/availability.ts), the same check the
 * download page's metadata uses; each caller only words the refusal.
 *
 * Presigned URLs are always generated before a download allowance is spent,
 * and handed out only after the atomic spend succeeds, so a storage failure
 * never burns a download and a refused spend never leaks a URL.
 */

type Refusal = { ok: false; reason: DropUnavailableReason }

/** Short-lived URLs when a counter (global or per-recipient) limits downloads. */
function presignExpiry(drop: { maxDownloads: number | null }, recipientId: string | null) {
    return drop.maxDownloads != null || recipientId != null ? LIMITED_DROP_PRESIGNED_URL_EXPIRES : undefined
}

/**
 * Download every file of a Drop at once (the "download all" button and the
 * REST batch route): one download allowance for the whole Drop.
 */
export async function downloadWholeDrop(
    dropId: string,
    recipientToken: string | null,
): Promise<Refusal | { ok: true; downloadUrls: Record<string, string>; recipientId: string | null }> {
    const drop = await prisma.drop.findUnique({
        where: { id: dropId },
        select: { ...DROP_ACCESS_SELECT, files: { select: { id: true, storageKey: true } } },
    })
    const unavailable = dropUnavailableReason(drop)
    if (unavailable || !drop) return { ok: false, reason: unavailable ?? "missing" }

    const access = await resolveDownloadAccess(dropId, drop.restrictToRecipients, recipientToken)
    if (!access.allowed) return { ok: false, reason: "restricted" }

    const expiresIn = presignExpiry(drop, access.recipientId)
    const downloadUrls: Record<string, string> = {}
    for (const file of drop.files) {
        downloadUrls[file.id] = await getPresignedDownloadUrl(file.storageKey, expiresIn)
    }

    if (!(await DropService.consumeDownload(dropId, access.recipientId))) {
        return { ok: false, reason: "limit_reached" }
    }
    return { ok: true, downloadUrls, recipientId: access.recipientId }
}

/**
 * Download one file of a Drop: one download allowance per file fetched.
 *
 * A resumed Range request is not counted on an unlimited, unrestricted Drop,
 * where the count is only a statistic. It is always counted otherwise: the
 * Range header isn't forwarded to storage (the URL is for the whole object),
 * so skipping the count would let `Range: bytes=1-` bypass a download limit.
 */
export async function downloadDropFile(
    dropId: string,
    fileId: string,
    recipientToken: string | null,
    options: { isResumeRange: boolean },
): Promise<Refusal | { ok: true; url: string; counted: boolean; recipientId: string | null }> {
    const file = await prisma.dropFile.findUnique({
        where: { id: fileId },
        select: { storageKey: true, drop: { select: DROP_ACCESS_SELECT } },
    })
    const drop = file?.drop.id === dropId ? file.drop : null
    const unavailable = dropUnavailableReason(drop)
    if (unavailable || !file || !drop) return { ok: false, reason: unavailable ?? "missing" }

    const access = await resolveDownloadAccess(dropId, drop.restrictToRecipients, recipientToken)
    if (!access.allowed) return { ok: false, reason: "restricted" }

    const limited = drop.maxDownloads != null || access.recipientId != null
    const url = await getPresignedDownloadUrl(file.storageKey, presignExpiry(drop, access.recipientId))

    const counted = limited || !options.isResumeRange
    if (counted && !(await DropService.consumeDownload(dropId, access.recipientId))) {
        return { ok: false, reason: "limit_reached" }
    }
    return { ok: true, url, counted, recipientId: access.recipientId }
}
