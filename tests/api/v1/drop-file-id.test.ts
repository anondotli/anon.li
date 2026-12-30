import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const rateLimit = vi.fn()
const auth = vi.fn()
const checkDropApiRateLimit = vi.fn()
const validateApiKey = vi.fn()
const hasExplicitApiKey = vi.fn()
const validateCsrf = vi.fn()
const getAuthUserState = vi.fn()
const getOrganizationAccessState = vi.fn()
const resolveDownloadAccess = vi.fn()
const consumeDownload = vi.fn()
const recordAccessEvent = vi.fn()
const deletePendingDropFileAndReleaseQuota = vi.fn().mockResolvedValue(null)

vi.mock("@/lib/auth/session", () => ({
    getSession: auth,
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        user: {
            findUnique: vi.fn(),
        },
        dropFile: {
            findUnique: vi.fn(),
            delete: vi.fn(),
        },
        orphanedFile: {
            deleteMany: vi.fn(),
        },
    },
}))

vi.mock("@/lib/services/drop/service", () => ({
    DropService: {
        consumeDownload,
    },
}))

vi.mock("@/lib/services/drop/storage", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/services/drop/storage")>()),
    deletePendingDropFileAndReleaseQuota,
}))

vi.mock("@/lib/services/drop/recipient", () => ({
    resolveDownloadAccess,
    recordAccessEvent,
}))

vi.mock("@/lib/infra/storage", () => ({
    getPresignedDownloadUrl: vi.fn(),
    abortMultipartUpload: vi.fn(),
    deleteObject: vi.fn(),
    deleteObjects: vi.fn(),
    LIMITED_DROP_PRESIGNED_URL_EXPIRES: 120,
}))

vi.mock("@/lib/infra/rate-limit", () => ({
    rateLimit,
    getClientIp: vi.fn().mockResolvedValue("127.0.0.1"),
    rateLimiters: {},
}))

vi.mock("@/lib/api/quota", () => ({
    checkApiQuota: vi.fn().mockResolvedValue({
        success: true,
        limit: 500,
        remaining: 499,
        reset: new Date(),
    }),
    checkDropApiRateLimit,
    createRateLimitHeaders: vi.fn().mockReturnValue(new Headers()),
}))

vi.mock("@/lib/api/auth", () => ({
    validateApiKey,
    hasExplicitApiKey,
}))

vi.mock("@/lib/auth/csrf", () => ({
    validateCsrf,
}))

vi.mock("@/lib/data/auth", () => ({
    getAuthUserState,
    getOrganizationAccessState,
    getAuthApiKeyRecord: vi.fn().mockResolvedValue(null),
    touchApiKeyLastUsed: vi.fn().mockResolvedValue(undefined),
}))

describe("GET /api/v1/drop/[id]/file/[fileId]", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        rateLimit.mockResolvedValue(null)
        resolveDownloadAccess.mockResolvedValue({ allowed: true, recipientId: null })
        consumeDownload.mockResolvedValue(true)
        recordAccessEvent.mockResolvedValue(undefined)
    })

    it("counts preview requests against the download limit", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { DropService } = await import("@/lib/services/drop/service")
        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")
        const { GET } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "d/fi/file-123",
            drop: {
                id: "drop-123",
                expiresAt: null,
                maxDownloads: 3,
                downloads: 0,
                deletedAt: null,
                disabled: false,
                uploadComplete: true,
                takenDown: false,
                customKey: false,
                uploadTokens: [],
            },
        })
        ;(getPresignedDownloadUrl as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("https://r2.example/file")

        const response = await GET(new NextRequest("http://localhost/api/v1/drop/drop-123/file/file-123?preview=1"), {
            params: Promise.resolve({ id: "drop-123", fileId: "file-123" }),
        })

        expect(DropService.consumeDownload).toHaveBeenCalledWith("drop-123", null)
        expect(response.status).toBe(302)
    })

    it("returns JSON instead of redirecting a recipient token to R2", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")
        const { GET } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "d/fi/file-123",
            drop: {
                id: "drop-123",
                expiresAt: null,
                maxDownloads: null,
                downloads: 0,
                deletedAt: null,
                disabled: false,
                uploadComplete: true,
                takenDown: false,
                customKey: false,
                uploadTokens: [],
                restrictToRecipients: false,
            },
        })
        ;(getPresignedDownloadUrl as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("https://r2.example/file")

        const response = await GET(
            new NextRequest("http://localhost/api/v1/drop/drop-123/file/file-123", {
                headers: {
                    Accept: "application/json",
                    "X-Drop-Recipient": "recipient-secret",
                },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(response.status).toBe(200)
        expect(response.headers.get("location")).toBeNull()
        expect(response.headers.get("referrer-policy")).toBe("no-referrer")
        await expect(response.json()).resolves.toMatchObject({ data: { url: "https://r2.example/file" } })
    })

    it("counts a Range request on a download-limited drop (no Range bypass)", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { DropService } = await import("@/lib/services/drop/service")
        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")
        const { GET } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "d/fi/file-123",
            drop: {
                id: "drop-123",
                expiresAt: null,
                maxDownloads: 3,
                downloads: 0,
                deletedAt: null,
                disabled: false,
                uploadComplete: true,
                takenDown: false,
                customKey: false,
                uploadTokens: [],
            },
        })
        ;(getPresignedDownloadUrl as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("https://r2.example/file")

        // `Range: bytes=1-` previously skipped the counter while the redirect still
        // handed out a full-object URL — a maxDownloads bypass. It must now count.
        const response = await GET(
            new NextRequest("http://localhost/api/v1/drop/drop-123/file/file-123", {
                headers: { Range: "bytes=1-" },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(DropService.consumeDownload).toHaveBeenCalledWith("drop-123", null)
        expect(response.status).toBe(302)
    })

    it("does not count a resumed-range request on an unlimited drop", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { DropService } = await import("@/lib/services/drop/service")
        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")
        const { GET } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "d/fi/file-123",
            drop: {
                id: "drop-123",
                expiresAt: null,
                maxDownloads: null,
                downloads: 0,
                deletedAt: null,
                disabled: false,
                uploadComplete: true,
                takenDown: false,
                customKey: false,
                uploadTokens: [],
            },
        })
        ;(getPresignedDownloadUrl as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("https://r2.example/file")

        const response = await GET(
            new NextRequest("http://localhost/api/v1/drop/drop-123/file/file-123", {
                headers: { Range: "bytes=1-" },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        // Unlimited drop: count is just a stat, so a resumed transfer must not double-count.
        expect(DropService.consumeDownload).not.toHaveBeenCalled()
        expect(response.status).toBe(302)
        // The owner's access log still shows who received the full-object URL.
        expect(recordAccessEvent).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ dropId: "drop-123", fileId: "file-123", eventType: "download" }),
        )
    })

    it("does not let Range bypass a recipient allowance on a globally unlimited drop", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { DropService } = await import("@/lib/services/drop/service")
        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")
        const { GET } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "d/fi/file-123",
            drop: {
                id: "drop-123",
                expiresAt: null,
                maxDownloads: null,
                downloads: 0,
                deletedAt: null,
                disabled: false,
                uploadComplete: true,
                takenDown: false,
                customKey: false,
                uploadTokens: [],
                restrictToRecipients: true,
            },
        })
        resolveDownloadAccess.mockResolvedValue({ allowed: true, recipientId: "recipient-123" })
        consumeDownload.mockResolvedValue(false)
        ;(getPresignedDownloadUrl as unknown as ReturnType<typeof vi.fn>).mockResolvedValue("https://r2.example/file")

        const response = await GET(
            new NextRequest("http://localhost/api/v1/drop/drop-123/file/file-123", {
                headers: {
                    Range: "bytes=1-",
                    "X-Drop-Recipient": "recipient-secret",
                },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(DropService.consumeDownload).toHaveBeenCalledWith("drop-123", "recipient-123")
        expect(response.status).toBe(410)
        const body = await response.text()
        expect(body).not.toContain("https://r2.example/file")
        expect(recordAccessEvent).not.toHaveBeenCalled()
        expect(JSON.parse(body).error).toEqual({ message: "Download limit reached.", code: "DOWNLOAD_LIMIT_REACHED" })
    })

    it("does not consume either allowance when presigning fails", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { DropService } = await import("@/lib/services/drop/service")
        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")
        const { GET } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "d/fi/file-123",
            drop: {
                id: "drop-123",
                expiresAt: null,
                maxDownloads: 3,
                downloads: 0,
                deletedAt: null,
                disabled: false,
                uploadComplete: true,
                takenDown: false,
                customKey: false,
                uploadTokens: [],
                restrictToRecipients: true,
            },
        })
        resolveDownloadAccess.mockResolvedValue({ allowed: true, recipientId: "recipient-123" })
        ;(getPresignedDownloadUrl as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(
            new Error("R2 signing failed"),
        )

        const response = await GET(
            new NextRequest("http://localhost/api/v1/drop/drop-123/file/file-123", {
                headers: { "X-Drop-Recipient": "recipient-secret" },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(response.status).toBe(500)
        expect(DropService.consumeDownload).not.toHaveBeenCalled()
    })
})

describe("DELETE /api/v1/drop/[id]/file/[fileId]", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        rateLimit.mockResolvedValue(null)
        auth.mockResolvedValue({ user: { id: "user-123" } })
        validateApiKey.mockResolvedValue(null)
        hasExplicitApiKey.mockReturnValue(false)
        getAuthUserState.mockResolvedValue({ id: "user-123", banned: false })
        deletePendingDropFileAndReleaseQuota.mockReset().mockResolvedValue(null)
        getOrganizationAccessState.mockResolvedValue({
            exists: true,
            suspended: false,
            subscribed: true,
        })
        checkDropApiRateLimit.mockResolvedValue({
            success: true,
            limit: 500,
            remaining: 499,
            reset: new Date(),
        })
    })

    it("claims a pending row before aborting and deleting its returned storage key", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { abortMultipartUpload, deleteObjects } = await import("@/lib/infra/storage")
        const { DELETE } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "selected-key",
            s3UploadId: "upload-123",
            drop: { id: "drop-123", userId: "user-123", organizationId: null },
        })
        deletePendingDropFileAndReleaseQuota.mockResolvedValueOnce({
            storageKey: "claimed-key",
            s3UploadId: "claimed-upload",
            size: BigInt(20),
        })
        ;(abortMultipartUpload as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
        ;(deleteObjects as ReturnType<typeof vi.fn>).mockResolvedValue([])

        const response = await DELETE(
            new Request("http://localhost/api/v1/drop/drop-123/file/file-123", {
                method: "DELETE",
                body: JSON.stringify({ upload_id: "upload-123" }),
                headers: {
                    origin: "http://localhost",
                    "content-type": "application/json",
                },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(response.status).toBe(200)
        await expect(response.json()).resolves.toMatchObject({ data: { id: "file-123", deleted: true } })
        expect(deletePendingDropFileAndReleaseQuota).toHaveBeenCalledWith("file-123")
        expect(abortMultipartUpload).toHaveBeenCalledWith("claimed-key", "claimed-upload")
        expect(deleteObjects).toHaveBeenCalledWith(["claimed-key"])
        expect(deletePendingDropFileAndReleaseQuota.mock.invocationCallOrder[0]).toBeLessThan(
            (abortMultipartUpload as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!,
        )
    })

    it("does not touch storage when a completed file wins the pending claim race", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { abortMultipartUpload, deleteObjects } = await import("@/lib/infra/storage")
        const { DELETE } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "stale-key",
            s3UploadId: "upload-123",
            drop: { id: "drop-123", userId: "user-123", organizationId: null },
        })
        deletePendingDropFileAndReleaseQuota.mockResolvedValueOnce(null)

        const response = await DELETE(
            new Request("http://localhost/api/v1/drop/drop-123/file/file-123", {
                method: "DELETE",
                body: JSON.stringify({ upload_id: "upload-123" }),
                headers: {
                    origin: "http://localhost",
                    "content-type": "application/json",
                },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(response.status).toBe(200)
        expect(abortMultipartUpload).not.toHaveBeenCalled()
        expect(deleteObjects).not.toHaveBeenCalled()
    })

    it("keeps the orphan record when claimed-object deletion fails", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { deleteObjects } = await import("@/lib/infra/storage")
        const { DELETE } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "selected-key",
            s3UploadId: "upload-123",
            drop: { id: "drop-123", userId: "user-123", organizationId: null },
        })
        deletePendingDropFileAndReleaseQuota.mockResolvedValueOnce({
            storageKey: "claimed-key",
            s3UploadId: null,
            size: BigInt(20),
        })
        ;(deleteObjects as ReturnType<typeof vi.fn>).mockResolvedValue(["claimed-key"])

        const response = await DELETE(
            new Request("http://localhost/api/v1/drop/drop-123/file/file-123", {
                method: "DELETE",
                body: JSON.stringify({ upload_id: "upload-123" }),
                headers: {
                    origin: "http://localhost",
                    "content-type": "application/json",
                },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(response.status).toBe(200)
        expect(deleteObjects).toHaveBeenCalledWith(["claimed-key"])
        expect(prisma.orphanedFile.deleteMany).not.toHaveBeenCalled()
    })

    it("rejects an org API key aborting the same user's personal drop", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { abortMultipartUpload, deleteObjects } = await import("@/lib/infra/storage")
        const { DELETE } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        validateApiKey.mockResolvedValue({
            user: { id: "user-123", subscriptions: [] },
            apiKeyId: "key-123",
            organizationId: "org-123",
            rateLimit: {
                success: true,
                limit: 500,
                remaining: 499,
                reset: new Date(),
            },
        })
        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "personal-key",
            s3UploadId: "upload-123",
            drop: {
                id: "drop-123",
                userId: "user-123",
                organizationId: null,
            },
        })

        const response = await DELETE(
            new Request("http://localhost/api/v1/drop/drop-123/file/file-123", {
                method: "DELETE",
                body: JSON.stringify({ upload_id: "upload-123" }),
                headers: {
                    authorization: "Bearer ak_org-key",
                    "content-type": "application/json",
                },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(response.status).toBe(403)
        await expect(response.json()).resolves.toMatchObject({
            error: { message: "Not allowed to abort this upload", code: "FORBIDDEN" },
            meta: { request_id: expect.any(String) },
        })
        expect(deletePendingDropFileAndReleaseQuota).not.toHaveBeenCalled()
        expect(abortMultipartUpload).not.toHaveBeenCalled()
        expect(deleteObjects).not.toHaveBeenCalled()
    })

    it("allows an org session to abort a same-org drop created by another member", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { abortMultipartUpload, deleteObjects } = await import("@/lib/infra/storage")
        const { DELETE } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        auth.mockResolvedValue({
            user: { id: "user-123" },
            activeOrganizationId: "org-123",
            activeOrgRole: "member",
        })
        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "file-123",
            storageKey: "selected-key",
            s3UploadId: "upload-123",
            drop: {
                id: "drop-123",
                userId: "other-member",
                organizationId: "org-123",
            },
        })
        deletePendingDropFileAndReleaseQuota.mockResolvedValueOnce({
            storageKey: "claimed-org-key",
            s3UploadId: "claimed-upload",
            size: BigInt(20),
        })
        ;(abortMultipartUpload as ReturnType<typeof vi.fn>).mockResolvedValue(undefined)
        ;(deleteObjects as ReturnType<typeof vi.fn>).mockResolvedValue([])

        const response = await DELETE(
            new Request("http://localhost/api/v1/drop/drop-123/file/file-123", {
                method: "DELETE",
                body: JSON.stringify({ upload_id: "upload-123" }),
                headers: {
                    origin: "http://localhost",
                    "content-type": "application/json",
                },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(response.status).toBe(200)
        await expect(response.json()).resolves.toMatchObject({ data: { id: "file-123", deleted: true } })
        expect(deletePendingDropFileAndReleaseQuota).toHaveBeenCalledWith("file-123")
        expect(abortMultipartUpload).toHaveBeenCalledWith("claimed-org-key", "claimed-upload")
        expect(deleteObjects).toHaveBeenCalledWith(["claimed-org-key"])
    })

    it("uses the dedicated upload-abort limiter", async () => {
        const limitedResponse = new Response(JSON.stringify({ error: "Too many requests" }), {
            status: 429,
            headers: { "content-type": "application/json" },
        })
        rateLimit.mockResolvedValue(limitedResponse)

        const { DELETE } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")

        const request = new Request("http://localhost/api/v1/drop/drop-123/file/file-123", {
            method: "DELETE",
            body: JSON.stringify({ upload_id: "upload-123" }),
            headers: {
                origin: "http://localhost",
                "content-type": "application/json",
            },
        })

        const response = await DELETE(request, {
            params: Promise.resolve({ id: "drop-123", fileId: "file-123" }),
        })

        expect(rateLimit).toHaveBeenCalledWith("dropAbortUpload", "user-123")
        expect(response.status).toBe(429)
    })

    it("surfaces database failures instead of reporting a false successful abort", async () => {
        const { prisma } = await import("@/lib/prisma")
        const { DELETE } = await import("@/app/api/v1/drop/[id]/file/[fileId]/route")
        ;(prisma.dropFile.findUnique as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
            new Error("database unavailable"),
        )

        const response = await DELETE(
            new Request("http://localhost/api/v1/drop/drop-123/file/file-123", {
                method: "DELETE",
                body: JSON.stringify({ upload_id: "upload-123" }),
                headers: {
                    origin: "http://localhost",
                    "content-type": "application/json",
                },
            }),
            { params: Promise.resolve({ id: "drop-123", fileId: "file-123" }) },
        )

        expect(response.status).toBe(500)
        await expect(response.json()).resolves.toMatchObject({
            error: { code: "INTERNAL_ERROR" },
        })
    })
})
