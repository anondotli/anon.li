import { describe, expect, it, vi } from "vitest"

import { dropUnavailableReason } from "@/lib/drop/availability"
import { DropService } from "@/lib/services/drop/service"

const db = vi.hoisted(() => ({ findUnique: vi.fn(), executeRaw: vi.fn() }))

vi.mock("@/lib/prisma", () => {
    const prisma = {
        $executeRaw: db.executeRaw,
        $transaction: (run: (tx: unknown) => unknown) => run(prisma),
        drop: { findUnique: db.findUnique },
    }
    return { prisma }
})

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
        ["missing", { ...available, deletedAt: new Date(), maxDownloads: 2, downloads: 1 }],
        ["missing", { ...available, deletedAt: new Date(), maxDownloads: 2, downloads: 2, takenDown: true }],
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

describe("a drop after its last allowed download", () => {
    it("tells the next visitor that the limit was reached", async () => {
        const row = { ...available, id: "drop-1", maxDownloads: 1, user: null, files: [] }
        db.findUnique.mockImplementation(async () => ({ ...row }))
        db.executeRaw.mockImplementation(async (sql: TemplateStringsArray) => {
            const statement = sql.join("?")
            if (statement.includes('SET "downloads" = "downloads" + 1')) row.downloads += 1
            if (statement.includes('SET "deletedAt" = NOW()')) row.deletedAt = new Date()
            return 1
        })

        await expect(DropService.consumeDownload("drop-1")).resolves.toBe(true)

        expect(row.deletedAt).not.toBeNull()
        await expect(DropService.getDropWithFiles("drop-1")).rejects.toMatchObject({
            reason: "limit_reached",
            statusCode: 410,
            code: "DOWNLOAD_LIMIT_REACHED",
        })
    })
})
