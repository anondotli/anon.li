import { describe, expect, it } from "vitest"

import { dropUnavailableReason } from "@/lib/drop/availability"

type DropState = Parameters<typeof dropUnavailableReason>[0]

const available: NonNullable<DropState> = {
    deletedAt: null,
    takenDown: false,
    disabled: false,
    uploadComplete: true,
    formStagingId: null,
    maxDownloads: null,
    downloads: 0,
    expiresAt: null,
    uploadTokens: [],
}

describe("dropUnavailableReason", () => {
    it("allows a live, complete, standalone drop", () => {
        expect(dropUnavailableReason(available)).toBeNull()
    })

    it.each<[string, DropState]>([
        ["missing", null],
        ["missing", { ...available, deletedAt: new Date() }],
        ["taken_down", { ...available, takenDown: true }],
        ["disabled", { ...available, disabled: true }],
        ["not_ready", { ...available, uploadComplete: false }],
        ["not_ready", { ...available, formStagingId: "form-1" }],
        ["not_ready", { ...available, uploadTokens: [{ id: "form-token" }] }],
        ["limit_reached", { ...available, maxDownloads: 2, downloads: 2 }],
        ["expired", { ...available, expiresAt: new Date(Date.now() - 1000) }],
    ])("reports %s", (reason, drop) => {
        expect(dropUnavailableReason(drop)).toBe(reason)
    })

    it("reports a takedown before any owner-controlled state", () => {
        expect(dropUnavailableReason({ ...available, takenDown: true, disabled: true, uploadComplete: false })).toBe(
            "taken_down",
        )
    })
})
