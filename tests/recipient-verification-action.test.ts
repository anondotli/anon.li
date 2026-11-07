/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const verifyByToken = vi.fn()
const getTurnstileError = vi.fn()

vi.mock("@/lib/services/recipient", () => ({
    RECIPIENT_TOKEN_EXPIRED: "RECIPIENT_TOKEN_EXPIRED",
    RecipientService: {
        verifyByToken,
    },
}))

vi.mock("@/lib/turnstile", () => ({
    getTurnstileError,
}))

describe("verifyRecipientByTokenAction", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        getTurnstileError.mockResolvedValue(null)
        verifyByToken.mockResolvedValue({
            alreadyVerified: false,
            recipient: { email: "recipient@example.com" },
        })
    })

    it("rejects verification before touching the token when turnstile fails", async () => {
        getTurnstileError.mockResolvedValueOnce("Bot verification failed. Please try again.")

        const { verifyRecipientByTokenAction } = await import("@/actions/recipient-verification")
        const result = await verifyRecipientByTokenAction("recipient-token", "bad-captcha")

        expect(getTurnstileError).toHaveBeenCalledWith("bad-captcha")
        expect(verifyByToken).not.toHaveBeenCalled()
        expect(result).toEqual({
            status: "error",
            message: "Bot verification failed. Please try again.",
            isExpired: false,
        })
    })

    it("verifies the recipient after a valid turnstile token", async () => {
        const { verifyRecipientByTokenAction } = await import("@/actions/recipient-verification")
        const result = await verifyRecipientByTokenAction("recipient-token", "captcha-token")

        expect(getTurnstileError).toHaveBeenCalledWith("captcha-token")
        expect(verifyByToken).toHaveBeenCalledWith("recipient-token")
        expect(result).toEqual({
            status: "success",
            email: "recipient@example.com",
        })
    })

    it("flags an expired link by error code, not by message text", async () => {
        const { ValidationError } = await import("@/lib/api-error-utils")
        verifyByToken.mockRejectedValueOnce(
            new ValidationError("Verification link has expired. Please request a new one.", "RECIPIENT_TOKEN_EXPIRED"),
        )

        const { verifyRecipientByTokenAction } = await import("@/actions/recipient-verification")
        const result = await verifyRecipientByTokenAction("recipient-token", "captcha-token")

        expect(result).toEqual({
            status: "error",
            message: "Verification link has expired. Please request a new one.",
            isExpired: true,
        })
    })

    it("does not treat other messages mentioning expiry as an expired link", async () => {
        const { NotFoundError } = await import("@/lib/api-error-utils")
        verifyByToken.mockRejectedValueOnce(new NotFoundError("Invalid or expired verification token"))

        const { verifyRecipientByTokenAction } = await import("@/actions/recipient-verification")
        const result = await verifyRecipientByTokenAction("recipient-token", "captcha-token")

        expect(result).toMatchObject({ status: "error", isExpired: false })
    })

    it("hides unexpected internal errors", async () => {
        verifyByToken.mockRejectedValueOnce(new Error("relation \"recipients\" does not exist"))

        const { verifyRecipientByTokenAction } = await import("@/actions/recipient-verification")
        const result = await verifyRecipientByTokenAction("recipient-token", "captcha-token")

        expect(result).toEqual({ status: "error", message: "Verification failed. Please try again.", isExpired: false })
    })
})
