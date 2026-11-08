/**
 * Tests for Drop API route limits
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

// Mock dependencies MUST be defined before imports that use them
// For Bun compatibility, avoid vi.hoisted() and use inline functions
vi.mock("next/navigation", () => ({
    redirect: vi.fn(),
    useRouter: vi.fn(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() })),
    usePathname: vi.fn(() => "/"),
    useSearchParams: vi.fn(() => new URLSearchParams()),
    notFound: vi.fn(),
    permanentRedirect: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        user: {
            findUnique: vi.fn(),
        },
        drop: {
            findMany: vi.fn(),
            count: vi.fn(),
        },
    },
}))

vi.mock("@/lib/auth/session", () => ({
    getSession: vi.fn(),
}))

vi.mock("@/lib/data/auth", () => ({
    getAuthUserState: vi.fn().mockResolvedValue({
        id: "user-123",
        isAdmin: false,
        banned: false,
        stripeSubscriptionId: null,
        stripePriceId: "price_123",
        stripeCurrentPeriodEnd: new Date(),
    }),
    getAuthApiKeyRecord: vi.fn().mockResolvedValue(null),
    touchApiKeyLastUsed: vi.fn().mockResolvedValue(undefined),
}))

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

vi.mock("@/lib/services/drop/service", () => ({
    DropService: {
        listDrops: vi.fn().mockResolvedValue({ drops: [], total: 0 }),
        createDrop: vi.fn(),
    },
}))

vi.mock("@/lib/infra/rate-limit", () => ({
    rateLimit: vi.fn().mockResolvedValue(null),
    getClientIp: vi.fn().mockResolvedValue("127.0.0.1"),
    rateLimiters: { dropCreateGuest: {} },
    monthlyApiLimiters: {
        dropFree: null,
        dropPlus: null,
        dropPro: null,
    },
}))

vi.mock("@/lib/auth/turnstile", () => ({
    requireTurnstile: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/lib/services/drop/upload-token", () => ({
    issueUploadToken: vi.fn().mockResolvedValue("guest-upload-token"),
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
    enforceMonthlyQuota: vi.fn().mockResolvedValue(undefined),
}))

import { getSession } from "@/lib/auth/session"
import * as limits from "@/lib/billing/limits"
import { prisma } from "@/lib/prisma"

describe("GET /api/v1/drop limits", () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it("should return limit from getDropLimits", async () => {
        // Dynamic import to ensure mocks are applied
        const { GET } = await import("@/app/api/v1/drop/route")

        // Mock authenticated user
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            user: { id: "user-123" },
        })

        // Mock DB return
        ;(prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            storageUsed: BigInt(100),
            stripePriceId: "price_123",
            stripeCurrentPeriodEnd: new Date(),
        })

        // Spy on limits
        const getDropLimitsSpy = vi.spyOn(limits, "getDropLimits")
        getDropLimitsSpy.mockReturnValue({
            maxStorage: 999999,
            maxFileSize: 999999,
            maxExpiry: 7,
            downloadLimits: true,
            features: {
                customKey: true,
                downloadLimits: true,
                noBranding: false,
                downloadNotifications: false,
                filePreview: true,
                recipientControls: true,
                accessLogs: false,
            },
        })

        const request = new Request("http://localhost/api/v1/drop")
        const response = await GET(request)
        const data = await response.json()

        // Verify it passes user data to getDropLimits
        expect(limits.getDropLimits).toHaveBeenCalledWith(
            expect.objectContaining({
                stripePriceId: "price_123",
            }),
        )

        // Verify it returns the mocked limit (apiList puts additional meta under `meta`)
        expect(data.meta.storage.limit).toBe("999999")
        expect(data.meta.storage.used).toBe("100")
    })
})

describe("GET /api/v1/drop storage limit", () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it("reports an admin storage grant above the plan limit, matching /api/v1/me", async () => {
        const { GET } = await import("@/app/api/v1/drop/route")
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: "user-123" } })
        ;(prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            storageUsed: BigInt(100),
            // 50 GB staff grant on a free plan (5 GB)
            storageLimit: BigInt(53_687_091_200),
            subscriptions: [],
        })

        const response = await GET(new Request("http://localhost/api/v1/drop"))
        const data = await response.json()

        expect(data.meta.storage.limit).toBe("53687091200")
    })
})

describe("POST /api/v1/drop validation", () => {
    const validUrl = "http://localhost"

    beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", validUrl)
    })

    it("should fail if customKey is true but missing crypto fields", async () => {
        const { POST } = await import("@/app/api/v1/drop/route")

        // Mock authenticated user
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            user: { id: "user-123" },
        })

        const body = {
            iv: "1234567890123456", // 16 chars
            file_count: 1,
            custom_key: true,
            // Missing salt, key, iv
        }

        const request = new Request("http://localhost/api/v1/drop", {
            method: "POST",
            body: JSON.stringify(body),
            headers: { Origin: validUrl },
        })

        const response = await POST(request)
        expect(response.status).toBe(400)

        const data = await response.json()
        expect(data.error.message).toBe("Validation failed")
        expect(data.error.code).toBe("VALIDATION_ERROR")
    })

    it("should succeed with valid custom key fields", async () => {
        const { POST } = await import("@/app/api/v1/drop/route")

        // Mock authenticated user
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            user: { id: "user-123" },
        })

        // Mock DropService.createDrop
        const mockCreateDrop = vi.fn().mockResolvedValue({
            dropId: "drop-123",
            expiresAt: new Date(),
        })

        const { DropService } = await import("@/lib/services/drop/service")
        DropService.createDrop = mockCreateDrop

        const body = {
            iv: "1234567890123456",
            file_count: 1,
            custom_key: true,
            salt: "a".repeat(43),
            custom_key_data: "a".repeat(79), // ~79 chars for password-encrypted key (base64url)
            custom_key_iv: "1234567890123456",
        }

        const request = new Request("http://localhost/api/v1/drop", {
            method: "POST",
            body: JSON.stringify(body),
            headers: { Origin: validUrl },
        })

        const response = await POST(request)
        expect(response.status).toBe(201)
        expect(mockCreateDrop).toHaveBeenCalled()
    })

    it("should succeed with valid public drop fields", async () => {
        const { POST } = await import("@/app/api/v1/drop/route")

        // Mock authenticated user
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            user: { id: "user-123" },
        })

        const { DropService } = await import("@/lib/services/drop/service")
        DropService.createDrop = vi.fn().mockResolvedValue({
            dropId: "drop-public",
            expiresAt: new Date(),
        })

        const body = {
            iv: "1234567890123456",
            file_count: 1,
            custom_key: false,
        }

        const request = new Request("http://localhost/api/v1/drop", {
            method: "POST",
            body: JSON.stringify(body),
            headers: { Origin: validUrl },
        })

        const response = await POST(request)
        expect(response.status).toBe(201)
        expect((await response.json()).data).toMatchObject({ drop_id: "drop-public", upload_token: null })
    })

    it("rejects the old camelCase field names", async () => {
        const { POST } = await import("@/app/api/v1/drop/route")
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: "user-123" } })

        const response = await POST(
            new Request("http://localhost/api/v1/drop", {
                method: "POST",
                body: JSON.stringify({ iv: "1234567890123456", fileCount: 1 }),
                headers: { Origin: validUrl },
            }),
        )

        expect(response.status).toBe(400)
        expect((await response.json()).error.message).toBe("Validation failed")
    })

    it("should fail if encryptedTitle is too long", async () => {
        const { POST } = await import("@/app/api/v1/drop/route")

        // Mock authenticated user
        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            user: { id: "user-123" },
        })

        const body = {
            iv: "1234567890123456",
            file_count: 1,
            encrypted_title: "a".repeat(1025), // 1024 limit
        }

        const request = new Request("http://localhost/api/v1/drop", {
            method: "POST",
            body: JSON.stringify(body),
            headers: { Origin: validUrl },
        })

        const response = await POST(request)
        expect(response.status).toBe(400)

        const data = await response.json()
        expect(data.error.message).toBe("Validation failed")
        expect(data.error.details.some((d: { field: string }) => d.field === "encrypted_title")).toBe(true)
    })

    it("fails closed when the guest allocation limiter is unavailable", async () => {
        const { POST } = await import("@/app/api/v1/drop/route")
        const { rateLimit } = await import("@/lib/infra/rate-limit")
        const { DropService } = await import("@/lib/services/drop/service")

        ;(getSession as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        // rateLimit() fails closed for dropCreateGuest (FAIL_CLOSED_LIMITERS):
        // with Redis down it answers 503 instead of letting the guest through.
        ;(rateLimit as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (key: string) =>
            key === "dropCreateGuest"
                ? Response.json({ error: "Service temporarily unavailable" }, { status: 503 })
                : null,
        )

        const request = new Request("http://localhost/api/v1/drop", {
            method: "POST",
            body: JSON.stringify({
                iv: "1234567890123456",
                file_count: 1,
                turnstile_token: "verified-token",
            }),
            headers: { Origin: validUrl },
        })

        const response = await POST(request)

        expect(response.status).toBe(503)
        expect((await response.json()).error.code).toBe("SERVICE_UNAVAILABLE")
        expect(rateLimit).toHaveBeenCalledWith("dropCreateGuest", "127.0.0.1")
        expect(DropService.createDrop).not.toHaveBeenCalled()
    })
})
