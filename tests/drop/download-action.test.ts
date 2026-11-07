import { beforeEach, describe, expect, it, vi } from "vitest"

const rateLimit = vi.fn()
const findDrop = vi.fn()
const resolveDownloadAccess = vi.fn()
const consumeDownload = vi.fn()
const getPresignedDownloadUrl = vi.fn()

vi.mock("next/cache", () => ({
    revalidatePath: vi.fn(),
}))

vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue(new Headers({ "user-agent": "vitest" })),
}))

vi.mock("@/lib/infra/rate-limit", () => ({
    rateLimit,
    getClientIp: vi.fn().mockResolvedValue("127.0.0.1"),
    rateLimiters: {},
}))

// No session: keep the real better-auth instance (and its OAuth resource
// seeding against the database) out of this test.
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn().mockResolvedValue(null) }))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        drop: { findUnique: findDrop },
    },
}))

vi.mock("@/lib/services/drop/service", () => ({
    DropService: { consumeDownload },
}))

vi.mock("@/lib/services/drop/recipient", () => ({
    resolveDownloadAccess,
    recordAccessEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/lib/infra/storage", () => ({
    abortMultipartUpload: vi.fn(),
    buildMultipartUploadParts: vi.fn(),
    getChunkPresignedUrls: vi.fn(),
    getPresignedDownloadUrl,
    LIMITED_DROP_PRESIGNED_URL_EXPIRES: 120,
}))

const availableDrop = {
    id: "drop-123",
    deletedAt: null,
    disabled: false,
    takenDown: false,
    uploadComplete: true,
    expiresAt: null,
    maxDownloads: 3,
    downloads: 0,
    restrictToRecipients: true,
    formStagingId: null,
    uploadTokens: [],
    files: [
        { id: "file-1", storageKey: "d/fi/file-1" },
        { id: "file-2", storageKey: "d/fi/file-2" },
    ],
}

describe("recordDownloadAction", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        rateLimit.mockResolvedValue(null)
        findDrop.mockResolvedValue(availableDrop)
        resolveDownloadAccess.mockResolvedValue({ allowed: true, recipientId: "recipient-123" })
        consumeDownload.mockResolvedValue(true)
    })

    it("refuses a form attachment that is still in staging", async () => {
        findDrop.mockResolvedValue({ ...availableDrop, formStagingId: "form-1" })
        const { recordDownloadAction } = await import("@/actions/drop")

        const result = await recordDownloadAction("drop-123", "recipient-secret")

        expect(result).toEqual({ error: "This drop is not yet available." })
        expect(getPresignedDownloadUrl).not.toHaveBeenCalled()
        expect(consumeDownload).not.toHaveBeenCalled()
    })

    it("does not consume either allowance when batch presigning fails", async () => {
        const { recordDownloadAction } = await import("@/actions/drop")
        getPresignedDownloadUrl
            .mockResolvedValueOnce("https://r2.example/d/fi/file-1")
            .mockRejectedValueOnce(new Error("R2 signing failed"))

        const result = await recordDownloadAction("drop-123", "recipient-secret")

        expect(result).toEqual({ error: "Failed to record download" })
        expect(consumeDownload).not.toHaveBeenCalled()
    })
})
