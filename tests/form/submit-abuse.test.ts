import { beforeEach, describe, expect, it, vi } from "vitest"

const { recordSubmission, requireTurnstile, rateLimit } = vi.hoisted(() => ({
    recordSubmission: vi.fn(),
    requireTurnstile: vi.fn(),
    rateLimit: vi.fn(),
}))

vi.mock("next/server", async (importOriginal) => {
    const actual = await importOriginal<typeof import("next/server")>()
    return { ...actual, after: vi.fn() }
})
vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => ({
        requestId: "request-1",
        userId: "authenticated-attacker",
        organizationId: null,
        orgRole: null,
    })),
)
vi.mock("@/lib/services/form/service", () => ({ FormService: { recordSubmission } }))
vi.mock("@/lib/services/form/notifications", () => ({ notifyFormSubmission: vi.fn() }))
vi.mock("@/lib/auth/turnstile", () => ({ requireTurnstile }))
vi.mock("@/lib/infra/rate-limit", () => ({
    getClientIp: vi.fn().mockResolvedValue("203.0.113.10"),
    rateLimit,
}))

import { POST } from "@/app/api/v1/form/[id]/submit/route"
import { ValidationError } from "@/lib/errors"

function request(turnstileToken?: string): Request {
    return new Request("https://anon.li/api/v1/form/abcdefghijkl/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            ephemeral_pub_key: "A".repeat(87),
            iv: "I".repeat(16),
            encrypted_payload: "ciphertext",
            ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
        }),
    })
}

beforeEach(() => {
    vi.clearAllMocks()
    rateLimit.mockResolvedValue(null)
})

describe("public Form submission abuse gates", () => {
    it("requires Turnstile even when the respondent is authenticated", async () => {
        requireTurnstile.mockRejectedValue(new ValidationError("Verification required. Please complete the challenge."))

        const response = await POST(request(), {
            params: Promise.resolve({ id: "abcdefghijkl" }),
        })

        expect(response.status).toBe(400)
        expect(requireTurnstile).toHaveBeenCalledWith(undefined)
        expect(recordSubmission).not.toHaveBeenCalled()
        expect(rateLimit).toHaveBeenCalledWith("formSubmit", "203.0.113.10")
    })

    it("rejects a failed Turnstile check before spending the target quota", async () => {
        requireTurnstile.mockRejectedValue(new ValidationError("Bot verification failed. Please try again."))

        const response = await POST(request("captcha-token"), {
            params: Promise.resolve({ id: "abcdefghijkl" }),
        })

        expect(response.status).toBe(400)
        expect(requireTurnstile).toHaveBeenCalledWith("captcha-token")
        expect(recordSubmission).not.toHaveBeenCalled()
    })
})

/**
 * Form ids shortened from 12 to 8 chars. Links minted before that change are
 * still in inboxes, so the route must accept both lengths and reach the service.
 * The id gate runs before Turnstile, so a rejected id is distinguishable by
 * message from a rejected captcha.
 */
describe("Form id length compatibility at the route boundary", () => {
    function submitWith(id: string) {
        return POST(
            new Request(`https://anon.li/api/v1/form/${id}/submit`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                    ephemeral_pub_key: "A".repeat(87),
                    iv: "I".repeat(16),
                    encrypted_payload: "ciphertext",
                    turnstile_token: "captcha-token",
                }),
            }),
            { params: Promise.resolve({ id }) },
        )
    }

    beforeEach(() => {
        requireTurnstile.mockResolvedValue(undefined)
        recordSubmission.mockResolvedValue({ id: "s".repeat(14), createdAt: new Date() })
    })

    it.each([
        ["a legacy 12-char id", "abcdefghijkl"],
        ["a new 8-char id", "a1b2c3d4"],
    ])("accepts %s and forwards it to the service", async (_label, id) => {
        const response = await submitWith(id)

        expect(response.status).toBe(201)
        expect(recordSubmission).toHaveBeenCalledWith(id, expect.anything(), expect.anything())
    })

    it("still rejects a malformed id before any captcha or service work", async () => {
        const response = await submitWith("SHORT")

        expect(response.status).toBe(400)
        await expect(response.json()).resolves.toMatchObject({
            error: { message: "Validation failed", details: [{ field: "id", message: "invalid form id" }] },
        })
        expect(requireTurnstile).not.toHaveBeenCalled()
        expect(recordSubmission).not.toHaveBeenCalled()
    })
})
