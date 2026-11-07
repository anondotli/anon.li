import type { Prisma } from "@prisma/client"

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
    if (!drop || drop.deletedAt) return "missing"
    if (drop.takenDown) return "taken_down"
    if (drop.disabled) return "disabled"
    // A completed form attachment stays private staging until the submission
    // that consumes its form-bound token is recorded.
    if (!drop.uploadComplete || drop.formStagingId || drop.uploadTokens.length > 0) return "not_ready"
    if (drop.maxDownloads && drop.downloads >= drop.maxDownloads) return "limit_reached"
    if (drop.expiresAt && new Date() > drop.expiresAt) return "expired"
    return null
}
