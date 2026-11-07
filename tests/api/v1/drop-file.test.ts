import { describe, it, expect, vi, beforeEach } from "vitest"

// Minimal mocks to prevent side-effects during import
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/email/send", () => ({
    getResendClient: vi.fn(),
    sendWelcomeEmail: vi.fn(),
    sendSubscriptionCanceledEmail: vi.fn(),
    sendPaymentActionRequiredEmail: vi.fn(),
    sendFileExpiringEmail: vi.fn(),
    sendDropExpiringEmail: vi.fn(),
    sendDownloadLimitReachedEmail: vi.fn(),
    sendDomainDeletedEmail: vi.fn(),
    sendDomainUnverifiedEmail: vi.fn(),
    sendMagicLinkEmail: vi.fn(),
    sendEmail: vi.fn(),
    sendRecipientVerificationEmail: vi.fn(),
    sendDowngradeWarningEmail: vi.fn(),
    sendResourcesScheduledForRemovalEmail: vi.fn(),
    sendResourcesDeletedEmail: vi.fn(),
    sendCryptoPaymentConfirmationEmail: vi.fn(),
    sendCryptoRenewalReminderEmail: vi.fn(),
}))
vi.mock("@/lib/infra/rate-limit", () => ({
    rateLimit: vi.fn().mockResolvedValue(null),
    getClientIp: vi.fn().mockResolvedValue("127.0.0.1"),
    rateLimiters: {},
    monthlyApiLimiters: {
        dropFree: null,
        dropPlus: null,
        dropPro: null,
    },
}))
vi.mock("@/lib/services/drop/service", () => ({
    DropService: {
        addFile: vi.fn(),
        rollbackProvisionedFile: vi.fn(),
    },
}))
vi.mock("@/lib/infra/storage", () => ({
    abortMultipartUpload: vi.fn(),
    buildMultipartUploadParts: vi.fn((encryptedSize: number, chunkSize: number, chunkCount: number) =>
        Array.from({ length: chunkCount }, (_, index) => ({
            partNumber: index + 1,
            contentLength:
                index === chunkCount - 1 ? encryptedSize - (chunkCount - 1) * (chunkSize + 16) : chunkSize + 16,
        })),
    ),
    getChunkPresignedUrls: vi.fn(),
    getPresignedDownloadUrl: vi.fn(),
}))
vi.mock("@/lib/auth/csrf", () => ({ validateCsrf: vi.fn() }))

vi.mock("@/lib/data/auth", () => ({
    getAuthUserState: vi.fn().mockResolvedValue({
        id: "user-123",
        banned: false,
        stripeSubscriptionId: null,
        stripePriceId: null,
        stripeCurrentPeriodEnd: null,
    }),
    getAuthApiKeyRecord: vi.fn().mockResolvedValue(null),
    touchApiKeyLastUsed: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        user: { findUnique: vi.fn() },
    },
}))

vi.mock("@/lib/api/quota", () => ({
    checkApiQuota: vi.fn().mockResolvedValue({
        success: true,
        limit: 500,
        remaining: 499,
        reset: new Date(),
    }),
    checkApiRateLimit: vi.fn().mockResolvedValue({
        success: true,
        limit: 500,
        remaining: 499,
        reset: new Date(),
    }),
    checkDropApiRateLimit: vi.fn().mockResolvedValue({
        success: true,
        limit: 500,
        remaining: 499,
        reset: new Date(),
    }),
    createRateLimitHeaders: vi.fn().mockReturnValue(new Headers()),
}))

vi.mock("@/lib/billing/limits", () => ({
    getDropLimits: vi.fn().mockReturnValue({
        maxStorage: 5 * 1024 * 1024 * 1024,
        maxExpiry: 3,
        downloadLimits: true,
        features: {},
    }),
}))

import { validateCsrf } from "@/lib/auth/csrf"
import { getSession } from "@/lib/auth/session"
import { prisma } from "@/lib/prisma"

describe("POST /api/v1/drop/[id]/file validation", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        ;(prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            stripePriceId: null,
            stripeCurrentPeriodEnd: null,
            storageUsed: BigInt(0),
            banned: false,
            banFileUpload: false,
        })
    })

    it("should fail if chunkCount exceeds 10000", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/file/route")
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: "user-123" } })

        const request = new Request("http://localhost/api/v1/drop/drop-123/file", {
            method: "POST",
            body: JSON.stringify({
                size: 1000,
                encryptedName: "test",
                iv: "1234567890123456",
                mimeType: "text/plain",
                chunkCount: 10001, // Over limit
                chunkSize: 100,
            }),
        })

        const response = await POST(request, { params: Promise.resolve({ id: "drop-123" }) })

        expect(response.status).toBe(400)
        expect((await response.json()).error).toMatchObject({
            message: "Invalid request body",
            code: "VALIDATION_ERROR",
        })
    })

    it("validates CSRF for session-authenticated file mutations", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/file/route")
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: "user-123" } })

        const request = new Request("http://localhost/api/v1/drop/drop-123/file", {
            method: "POST",
            body: JSON.stringify({
                size: 1000,
                encryptedName: "test",
                iv: "1234567890123456",
                mimeType: "text/plain",
                chunkCount: 10001,
                chunkSize: 100,
            }),
            headers: { "content-type": "application/json", origin: "http://localhost" },
        })

        await POST(request, { params: Promise.resolve({ id: "drop-123" }) })

        expect(validateCsrf).toHaveBeenCalledWith(request)
    })

    it("should pass validation for a multi-chunk upload with GCM encryption overhead", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/file/route")
        const { DropService } = await import("@/lib/services/drop/service")
        const { buildMultipartUploadParts, getChunkPresignedUrls } = await import("@/lib/infra/storage")
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: "user-123" } })
        ;(DropService.addFile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            storageKey: "test-key",
            s3UploadId: "test-upload-id",
            fileId: "test-file-id",
        })

        const request = new Request("http://localhost/api/v1/drop/drop-123/file", {
            method: "POST",
            body: JSON.stringify({
                size: 104857632, // Encrypted size for 100MB original file size (100MB + 2 * 16 bytes auth tag)
                encryptedName: "test",
                iv: "1234567890123456",
                mimeType: "text/plain",
                chunkCount: 2,
                chunkSize: 52428800, // 50MB (MIN_CHUNK_SIZE)
            }),
            headers: { "content-type": "application/json", origin: "http://localhost" },
        })

        const response = await POST(request, { params: Promise.resolve({ id: "drop-123" }) })

        expect(response.status).not.toBe(400) // Should not fail schema validation
        expect(buildMultipartUploadParts).toHaveBeenCalledWith(104857632, 52428800, 2)
        expect(getChunkPresignedUrls).toHaveBeenCalledWith("test-key", "test-upload-id", [
            { partNumber: 1, contentLength: 52428816 },
            { partNumber: 2, contentLength: 52428816 },
        ])
    })

    it("rolls back the file reservation if URL signing fails", async () => {
        const { POST } = await import("@/app/api/v1/drop/[id]/file/route")
        const { DropService } = await import("@/lib/services/drop/service")
        const { getChunkPresignedUrls } = await import("@/lib/infra/storage")
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: "user-123" } })
        ;(DropService.addFile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            storageKey: "test-key",
            s3UploadId: "test-upload-id",
            fileId: "test-file-id",
        })
        ;(getChunkPresignedUrls as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(
            new Error("signing unavailable"),
        )

        const response = await POST(
            new Request("http://localhost/api/v1/drop/drop-123/file", {
                method: "POST",
                body: JSON.stringify({
                    size: 104857632,
                    encryptedName: "test",
                    iv: "1234567890123456",
                    mimeType: "text/plain",
                    chunkCount: 2,
                    chunkSize: 52428800,
                }),
                headers: { "content-type": "application/json", origin: "http://localhost" },
            }),
            { params: Promise.resolve({ id: "drop-123" }) },
        )

        expect(response.status).toBe(500)
        expect(DropService.rollbackProvisionedFile).toHaveBeenCalledWith({
            storageKey: "test-key",
            s3UploadId: "test-upload-id",
            fileId: "test-file-id",
        })
    })
})
