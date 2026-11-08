/**
 * Guest-upload integration tests. Exercise the POST /api/v1/drop guest branch
 * and the X-Upload-Token gate on the file-write routes, covering:
 *   - guest create returns a single-use upload_token
 *   - authenticated create does NOT return an upload_token
 *   - guest create rejects an ownerKey payload
 *   - add-file rejects missing / wrong / cross-drop tokens
 */

import { describe, it, expect, vi, beforeEach } from "vitest"

const issueUploadTokenMock = vi.fn()
const revokeUploadTokensMock = vi.fn()
const resolveTokenUploadAccessMock = vi.fn()
const validateFormDropFileMock = vi.fn()
const requireTurnstileMock = vi.fn()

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
        createDrop: vi.fn(),
        addFile: vi.fn(),
    },
}))
vi.mock("@/lib/services/drop/upload-token", () => ({
    issueUploadToken: issueUploadTokenMock,
    revokeUploadTokens: revokeUploadTokensMock,
}))
vi.mock("@/lib/services/form/upload", () => ({
    resolveTokenUploadAccess: resolveTokenUploadAccessMock,
    scopeForTokenUploadAccess: vi.fn(() => null),
    validateFormDropFile: validateFormDropFileMock,
}))
vi.mock("@/lib/auth/turnstile", () => ({
    requireTurnstile: requireTurnstileMock,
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
    getChunkPresignedUrls: vi.fn().mockResolvedValue({}),
    getPresignedDownloadUrl: vi.fn(),
}))
vi.mock("@/lib/auth/csrf", () => ({ validateCsrf: vi.fn() }))
vi.mock("@/lib/data/auth", () => ({
    getAuthUserState: vi.fn().mockResolvedValue(null),
    getAuthApiKeyRecord: vi.fn().mockResolvedValue(null),
    touchApiKeyLastUsed: vi.fn().mockResolvedValue(undefined),
}))
vi.mock("@/lib/vault/drop-owner-keys", () => ({
    DropOwnerKeyConflictError: class DropOwnerKeyConflictError extends Error {},
    persistOwnedDropKey: vi.fn(),
}))
vi.mock("@/lib/prisma", () => ({
    prisma: {
        user: { findUnique: vi.fn() },
        userSecurity: { findUnique: vi.fn() },
        drop: { deleteMany: vi.fn() },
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

import { getSession } from "@/lib/auth/session"
import { ValidationError } from "@/lib/errors"
import { DropService } from "@/lib/services/drop/service"

const validDropBody = {
    iv: "AAAAAAAAAAAAAAAA",
    file_count: 1,
}

function makeRequest(body: unknown, headers: Record<string, string> = {}): Request {
    return new Request("http://localhost/api/v1/drop", {
        method: "POST",
        body: JSON.stringify(body),
        headers: {
            "content-type": "application/json",
            origin: "http://localhost",
            ...headers,
        },
    })
}

describe("POST /api/v1/drop guest branch", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        ;(DropService.createDrop as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            dropId: "drop-new",
            expiresAt: new Date("2026-04-22T00:00:00Z"),
        })
        requireTurnstileMock.mockResolvedValue(undefined)
    })

    it("returns an upload_token when no session is present", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        issueUploadTokenMock.mockResolvedValue("raw-guest-token")

        const { POST } = await import("@/app/api/v1/drop/route")
        const response = await POST(makeRequest(validDropBody))

        expect(response.status).toBe(201)
        const body = await response.json()
        expect(body.data.drop_id).toBe("drop-new")
        expect(body.data.upload_token).toBe("raw-guest-token")
        expect(body.data.owner_key_stored).toBe(false)
        expect(issueUploadTokenMock).toHaveBeenCalledWith("drop-new")
        expect(DropService.createDrop).toHaveBeenCalledWith(
            null,
            expect.objectContaining({
                iv: validDropBody.iv,
            }),
        )
    })

    it("rejects guest create when turnstile validation fails", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        requireTurnstileMock.mockRejectedValueOnce(
            new ValidationError("Verification required. Please complete the challenge."),
        )

        const { POST } = await import("@/app/api/v1/drop/route")
        const response = await POST(makeRequest(validDropBody))

        expect(response.status).toBe(400)
        expect(requireTurnstileMock).toHaveBeenCalledWith(undefined)
        expect(DropService.createDrop).not.toHaveBeenCalled()
        expect(issueUploadTokenMock).not.toHaveBeenCalled()
    })

    it("passes the guest turnstile token to validation before creating a drop", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        issueUploadTokenMock.mockResolvedValue("raw-guest-token")

        const { POST } = await import("@/app/api/v1/drop/route")
        const response = await POST(
            makeRequest({
                ...validDropBody,
                turnstile_token: "captcha-token",
            }),
        )

        expect(response.status).toBe(201)
        expect(requireTurnstileMock).toHaveBeenCalledWith("captcha-token")
        expect(DropService.createDrop).toHaveBeenCalledWith(
            null,
            expect.objectContaining({
                iv: validDropBody.iv,
            }),
        )
    })

    it("does not return an upload_token for authenticated callers", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            user: { id: "user-123" },
            twoFactorVerified: true,
            requires2FA: false,
        })
        const { getAuthUserState } = await import("@/lib/data/auth")
        ;(getAuthUserState as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "user-123",
            banned: false,
            stripeSubscriptionId: null,
            stripePriceId: null,
            stripeCurrentPeriodEnd: null,
        })

        const { POST } = await import("@/app/api/v1/drop/route")
        const response = await POST(makeRequest(validDropBody))

        expect(response.status).toBe(201)
        const body = await response.json()
        expect(body.data.upload_token).toBeNull()
        expect(issueUploadTokenMock).not.toHaveBeenCalled()
        expect(requireTurnstileMock).not.toHaveBeenCalled()
    })

    it("rejects an owner_key payload from guest callers", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)

        const { POST } = await import("@/app/api/v1/drop/route")
        const response = await POST(
            makeRequest({
                ...validDropBody,
                owner_key: {
                    wrapped_key: "A".repeat(64),
                    vault_id: "cmau000000000000000000001",
                    vault_generation: 1,
                },
            }),
        )

        expect(response.status).toBe(400)
        expect((await response.json()).error.details).toEqual([
            { field: "owner_key", message: "Owner keys are only available for authenticated drops" },
        ])
        expect(DropService.createDrop).not.toHaveBeenCalled()
        expect(issueUploadTokenMock).not.toHaveBeenCalled()
    })

    it("rejects guest create when the per-IP daily cap is exceeded", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        const { rateLimit } = await import("@/lib/infra/rate-limit")
        ;(rateLimit as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) =>
            key === "dropCreateGuest" ? Response.json({ error: "Too many requests" }, { status: 429 }) : null,
        )

        const { POST } = await import("@/app/api/v1/drop/route")
        const response = await POST(makeRequest(validDropBody))

        expect(response.status).toBe(429)
        expect((await response.json()).error.code).toBe("RATE_LIMITED")
        expect(DropService.createDrop).not.toHaveBeenCalled()
        expect(issueUploadTokenMock).not.toHaveBeenCalled()
    })
})

describe("POST /api/v1/drop/[id]/file guest branch", () => {
    const validFileBody = {
        size: 1000,
        encrypted_name: "test",
        iv: "1234567890123456",
        mime_type: "text/plain",
        chunk_count: 1,
        chunk_size: 1000,
    }

    beforeEach(() => {
        vi.clearAllMocks()
        ;(DropService.addFile as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            fileId: "file-new",
            s3UploadId: "s3-id",
            storageKey: "key",
        })
    })

    function makeFileRequest(body: unknown, headers: Record<string, string> = {}): Request {
        return new Request("http://localhost/api/v1/drop/drop-123/file", {
            method: "POST",
            body: JSON.stringify(body),
            headers: {
                "content-type": "application/json",
                origin: "http://localhost",
                ...headers,
            },
        })
    }

    it("rejects guest add-file without an X-Upload-Token header", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        resolveTokenUploadAccessMock.mockResolvedValue(null)

        const { POST } = await import("@/app/api/v1/drop/[id]/file/route")
        const response = await POST(makeFileRequest(validFileBody), { params: Promise.resolve({ id: "drop-123" }) })

        expect(response.status).toBe(401)
        expect(DropService.addFile).not.toHaveBeenCalled()
    })

    it("rejects guest add-file when token upload access is invalid", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        resolveTokenUploadAccessMock.mockResolvedValue(null)

        const { POST } = await import("@/app/api/v1/drop/[id]/file/route")
        const response = await POST(makeFileRequest(validFileBody, { "x-upload-token": "bad-token" }), {
            params: Promise.resolve({ id: "drop-123" }),
        })

        expect(response.status).toBe(401)
        expect(resolveTokenUploadAccessMock).toHaveBeenCalled()
        expect(DropService.addFile).not.toHaveBeenCalled()
    })

    it("accepts guest add-file with a valid X-Upload-Token and passes null userId", async () => {
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        resolveTokenUploadAccessMock.mockResolvedValue({ mode: "guest", effectiveUserId: null, formId: null })

        const { POST } = await import("@/app/api/v1/drop/[id]/file/route")
        const response = await POST(makeFileRequest(validFileBody, { "x-upload-token": "good-token" }), {
            params: Promise.resolve({ id: "drop-123" }),
        })

        expect(response.status).toBe(201)
        expect(DropService.addFile).toHaveBeenCalledWith(null, expect.objectContaining({ dropId: "drop-123" }))
    })
})
