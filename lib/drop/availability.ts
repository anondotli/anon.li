import type { Prisma } from "@prisma/client"

import { ApiError } from "@/lib/errors"

/**
 * The public download gate for Drops: whether a visitor may fetch a Drop's
 * ciphertext right now. The download page's metadata, the download action and
 * the REST download routes all decide with {@link dropUnavailableReason}.
 */

export type DropUnavailableReason =
    | "missing"
    | "taken_down"
    | "disabled"
    | "not_ready"
    | "limit_reached"
    | "expired"
    /** Recipient-restricted Drop without a valid recipient token. */
    | "restricted"

/** Visitor-facing wording for each reason (the download page shows these). */
export const DROP_UNAVAILABLE_MESSAGES: Record<DropUnavailableReason, string> = {
    missing: "Drop not found",
    taken_down: "This drop has been removed due to a policy violation.",
    disabled: "This link has been disabled by the owner.",
    not_ready: "This drop is not yet available.",
    limit_reached: "Download limit reached.",
    expired: "This drop has expired.",
    restricted: "This drop is not available.",
}

/**
 * How the API reports each reason (codes are listed in ErrorCodes,
 * lib/api/response.ts). A restricted drop answers like a missing one.
 */
const REFUSAL_STATUS: Record<DropUnavailableReason, { status: number; code: string }> = {
    missing: { status: 404, code: "NOT_FOUND" },
    restricted: { status: 404, code: "NOT_FOUND" },
    not_ready: { status: 409, code: "DROP_NOT_READY" },
    disabled: { status: 403, code: "DROP_DISABLED" },
    expired: { status: 410, code: "DROP_EXPIRED" },
    limit_reached: { status: 410, code: "DOWNLOAD_LIMIT_REACHED" },
    taken_down: { status: 410, code: "TAKEN_DOWN" },
}

/** A refused download, carrying the visitor-facing message and the API status and code for its reason. */
export class DropUnavailableError extends ApiError {
    constructor(readonly reason: DropUnavailableReason) {
        super(DROP_UNAVAILABLE_MESSAGES[reason], REFUSAL_STATUS[reason].status, REFUSAL_STATUS[reason].code)
        this.name = "DropUnavailableError"
    }
}

/** The Drop columns the gate reads. */
export const DROP_ACCESS_SELECT = {
    id: true,
    deletedAt: true,
    takenDown: true,
    disabled: true,
    uploadComplete: true,
    formStagingId: true,
    maxDownloads: true,
    downloads: true,
    expiresAt: true,
    restrictToRecipients: true,
    // Form-bound tokens mark a form attachment still in staging.
    uploadTokens: { where: { formId: { not: null } }, select: { id: true } },
} satisfies Prisma.DropSelect

type DropAccessState = Prisma.DropGetPayload<{ select: typeof DROP_ACCESS_SELECT }>

/** Why the Drop can't be downloaded right now, or null when it can (recipient access aside). */
export function dropUnavailableReason(
    drop: Omit<DropAccessState, "id" | "restrictToRecipients"> | null,
): Exclude<DropUnavailableReason, "restricted"> | null {
    if (!drop) return "missing"
    const limitReached = Boolean(drop.maxDownloads && drop.downloads >= drop.maxDownloads)
    // The last allowed download soft-deletes the drop. No other deletion is
    // told apart from a drop that never existed.
    if (drop.deletedAt) return limitReached && !drop.takenDown ? "limit_reached" : "missing"
    if (drop.takenDown) return "taken_down"
    if (drop.disabled) return "disabled"
    // A completed form attachment stays private staging until the submission
    // that consumes its form-bound token is recorded.
    if (!drop.uploadComplete || drop.formStagingId || drop.uploadTokens.length > 0) return "not_ready"
    if (limitReached) return "limit_reached"
    if (drop.expiresAt && new Date() > drop.expiresAt) return "expired"
    return null
}
