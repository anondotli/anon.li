import { beforeEach, describe, expect, it, vi } from "vitest"

const findDrop = vi.fn()
const resolveDownloadAccess = vi.fn()
const consumeDownload = vi.fn()
const recordAccessEvent = vi.fn()
const getPresignedDownloadUrl = vi.fn()

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => ({
        userId: null,
        organizationId: null,
        orgRole: null,
    })),
)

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
    recordAccessEvent,
}))

vi.mock("@/lib/infra/storage", () => ({
    getPresignedDownloadUrl,
    LIMITED_DROP_PRESIGNED_URL_EXPIRES: 120,
}))

vi.mock("@/lib/infra/rate-limit", () => ({
    getClientIp: vi.fn().mockResolvedValue("127.0.0.1"),
}))

const availableDrop = {
    id: "drop-123",
    disabled: false,
    takenDown: false,
    deletedAt: null,
    uploadComplete: true,
    expiresAt: null,
    maxDownloads: 3,
    downloads: 0,
    restrictToRecipients: true,
    uploadTokens: [],
    files: [
        { id: "file-1", storageKey: "d/fi/file-1" },
        { id: "file-2", storageKey: "d/fi/file-2" },
    ],
}

describe("POST /api/v1/drop/[id]/download", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        findDrop.mockResolvedValue(availableDrop)
        resolveDownloadAccess.mockResolvedValue({ allowed: true, recipientId: "recipient-123" })
        consumeDownload.mockResolvedValue(true)
        getPresignedDownloadUrl.mockImplementation(async (key: string) => `https://r2.example/${key}`)
    })

    it("returns the documented v1 error envelope when the allowance is exhausted", async () => {
        consumeDownload.mockResolvedValue(false)
        const { POST } = await import("@/app/api/v1/drop/[id]/download/route")
        const response = await POST(
            new Request("http://localhost/api/v1/drop/drop-123/download", {
                method: "POST",
                headers: { "X-Drop-Recipient": "recipient-secret" },
            }),
            { params: Promise.resolve({ id: "drop-123" }) },
        )

        expect(response.status).toBe(410)
        await expect(response.json()).resolves.toEqual({
            error: { message: "Download limit reached.", code: "DOWNLOAD_LIMIT_REACHED" },
            meta: { request_id: "req_test" },
        })
    })

    it("presigns the entire batch before atomically consuming allowances", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/download/route")
        const response = await POST(
            new Request("http://localhost/api/v1/drop/drop-123/download", {
                method: "POST",
                headers: { "X-Drop-Recipient": "recipient-secret" },
            }),
            { params: Promise.resolve({ id: "drop-123" }) },
        )

        expect(response.status).toBe(200)
        await expect(response.json()).resolves.toMatchObject({
            data: { download_urls: { "file-1": expect.any(String), "file-2": expect.any(String) } },
        })
        expect(getPresignedDownloadUrl).toHaveBeenCalledTimes(2)
        expect(consumeDownload).toHaveBeenCalledWith("drop-123", "recipient-123")
        expect(getPresignedDownloadUrl.mock.invocationCallOrder[1]).toBeLessThan(
            consumeDownload.mock.invocationCallOrder[0]!,
        )
    })

    it("consumes neither allowance when any presign fails", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/download/route")
        getPresignedDownloadUrl
            .mockResolvedValueOnce("https://r2.example/d/fi/file-1")
            .mockRejectedValueOnce(new Error("R2 signing failed"))

        const response = await POST(
            new Request("http://localhost/api/v1/drop/drop-123/download", {
                method: "POST",
                headers: { "X-Drop-Recipient": "recipient-secret" },
            }),
            { params: Promise.resolve({ id: "drop-123" }) },
        )

        expect(response.status).toBe(500)

        expect(consumeDownload).not.toHaveBeenCalled()
    })

    it("does not disclose already-presigned URLs when the atomic cap check fails", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/download/route")
        consumeDownload.mockResolvedValue(false)

        const response = await POST(
            new Request("http://localhost/api/v1/drop/drop-123/download", {
                method: "POST",
                headers: { "X-Drop-Recipient": "recipient-secret" },
            }),
            { params: Promise.resolve({ id: "drop-123" }) },
        )

        expect(response.status).toBe(410)
        const body = (await response.json()) as Record<string, unknown>
        expect(body.data).toBeUndefined()
    })

    it("still records download statistics for an unlimited anonymous drop", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/download/route")
        findDrop.mockResolvedValue({
            ...availableDrop,
            maxDownloads: null,
            restrictToRecipients: false,
        })
        resolveDownloadAccess.mockResolvedValue({ allowed: true, recipientId: null })

        const response = await POST(new Request("http://localhost/api/v1/drop/drop-123/download", { method: "POST" }), {
            params: Promise.resolve({ id: "drop-123" }),
        })

        expect(response.status).toBe(200)
        expect(consumeDownload).toHaveBeenCalledWith("drop-123", null)
        expect(getPresignedDownloadUrl).toHaveBeenCalledWith("d/fi/file-1", undefined)
    })

    it("does not expose presigned URLs for a staged form attachment", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/download/route")
        findDrop.mockResolvedValue({ ...availableDrop, formStagingId: "form-1" })

        const response = await POST(new Request("http://localhost/api/v1/drop/drop-123/download", { method: "POST" }), {
            params: Promise.resolve({ id: "drop-123" }),
        })

        expect(response.status).toBe(409)
        await expect(response.json()).resolves.toMatchObject({ error: { code: "DROP_NOT_READY" } })
        expect(getPresignedDownloadUrl).not.toHaveBeenCalled()
        expect(consumeDownload).not.toHaveBeenCalled()
    })

    it("keeps token-only staging private during a rolling deployment", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/download/route")
        findDrop.mockResolvedValue({
            ...availableDrop,
            formStagingId: null,
            uploadTokens: [{ id: "legacy-form-token" }],
        })

        const response = await POST(new Request("http://localhost/api/v1/drop/drop-123/download", { method: "POST" }), {
            params: Promise.resolve({ id: "drop-123" }),
        })

        expect(response.status).toBe(409)
        expect(getPresignedDownloadUrl).not.toHaveBeenCalled()
    })
})
