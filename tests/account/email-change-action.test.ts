import { APIError } from "@better-auth/core/error"
import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
    getSession: vi.fn(),
    getAuthUserState: vi.fn(),
    changeEmail: vi.fn(),
    rememberForwardingChoice: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({ getSession: m.getSession }))
vi.mock("@/lib/data/auth", () => ({ getAuthUserState: m.getAuthUserState, getOrganizationSuspension: vi.fn() }))
vi.mock("@/lib/auth/server", () => ({ auth: { api: { changeEmail: m.changeEmail } } }))
vi.mock("@/lib/services/account-email", () => ({ rememberForwardingChoice: m.rememberForwardingChoice }))
vi.mock("@/lib/infra/rate-limit", () => ({ rateLimit: vi.fn(async () => null), isRateLimitOutage: () => false }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ cookie: "session=abc" })) }))

import { requestEmailChangeAction } from "@/actions/account-email"

function session(overrides: { twoFactorEnabled?: boolean; twoFactorVerified?: boolean } = {}) {
    return {
        user: {
            id: "user-1",
            email: "Old@Example.com",
            isAdmin: false,
            twoFactorEnabled: overrides.twoFactorEnabled ?? false,
        },
        twoFactorVerified: overrides.twoFactorVerified ?? false,
        activeOrganizationId: null,
        activeOrgRole: null,
        activeOrgEnforce2FA: false,
    }
}

beforeEach(() => {
    vi.clearAllMocks()
    m.getSession.mockResolvedValue(session())
    m.getAuthUserState.mockResolvedValue({ id: "user-1", banned: false })
    m.changeEmail.mockResolvedValue({ status: true })
    m.rememberForwardingChoice.mockResolvedValue(undefined)
})

describe("requestEmailChangeAction", () => {
    it("stores the forwarding choice, then asks better-auth to mail the current address", async () => {
        const result = await requestEmailChangeAction({ newEmail: "  New@Proton.me ", moveForwarding: true })

        expect(result).toEqual({ success: true, data: { confirmationSentTo: "old@example.com" } })
        expect(m.rememberForwardingChoice).toHaveBeenCalledWith("user-1", "new@proton.me", true)
        expect(m.changeEmail).toHaveBeenCalledWith({
            body: { newEmail: "new@proton.me", callbackURL: "/email-change" },
            headers: expect.any(Headers),
        })
        expect(m.rememberForwardingChoice.mock.invocationCallOrder[0]).toBeLessThan(
            m.changeEmail.mock.invocationCallOrder[0]!,
        )
    })

    it("rejects the current address and malformed input without sending anything", async () => {
        const same = await requestEmailChangeAction({ newEmail: "old@example.com", moveForwarding: false })
        expect(same).toMatchObject({ code: "EMAIL_UNCHANGED", error: "That's already your account email." })

        const malformed = await requestEmailChangeAction({ newEmail: "nope", moveForwarding: false })
        expect(malformed.error).toBe("Enter a valid email address")

        expect(m.rememberForwardingChoice).not.toHaveBeenCalled()
        expect(m.changeEmail).not.toHaveBeenCalled()
    })

    it("refuses a session with a pending 2FA challenge before touching anything", async () => {
        m.getSession.mockResolvedValue(session({ twoFactorEnabled: true, twoFactorVerified: false }))

        const result = await requestEmailChangeAction({ newEmail: "new@proton.me", moveForwarding: false })

        expect(result.error).toBe("Two-factor authentication required")
        expect(m.changeEmail).not.toHaveBeenCalled()
    })

    it("sends nothing when the forwarding choice can't be stored", async () => {
        m.rememberForwardingChoice.mockRejectedValue(new Error("redis down"))

        const result = await requestEmailChangeAction({ newEmail: "new@proton.me", moveForwarding: true })

        expect(result.code).toBe("EMAIL_CHANGE_UNAVAILABLE")
        expect(m.changeEmail).not.toHaveBeenCalled()
    })

    it("passes the gate's message and code through, so the UI can ask for a fresh sign-in", async () => {
        m.changeEmail.mockRejectedValue(
            APIError.from("FORBIDDEN", {
                code: "SESSION_NOT_FRESH",
                message: "For your security, sign in again before changing your email address.",
            }),
        )

        const result = await requestEmailChangeAction({ newEmail: "new@proton.me", moveForwarding: false })

        expect(result).toEqual({
            code: "SESSION_NOT_FRESH",
            error: "For your security, sign in again before changing your email address.",
        })
    })

    it("maps address rejections, rate limits and delivery failures to user-facing errors", async () => {
        m.changeEmail.mockRejectedValueOnce(
            APIError.from("BAD_REQUEST", { code: "INVALID_NEW_EMAIL", message: "Use an inbox outside anon.li." }),
        )
        expect(await requestEmailChangeAction({ newEmail: "me@anon.li", moveForwarding: false })).toEqual({
            code: "INVALID_NEW_EMAIL",
            error: "Use an inbox outside anon.li.",
        })

        m.changeEmail.mockRejectedValueOnce(
            APIError.from("TOO_MANY_REQUESTS", { code: "EMAIL_CHANGE_RATE_LIMITED", message: "Too many attempts." }),
        )
        expect(await requestEmailChangeAction({ newEmail: "new@proton.me", moveForwarding: false })).toMatchObject({
            code: "EMAIL_CHANGE_RATE_LIMITED",
            error: "Too many email change requests. Please try again later.",
        })

        m.changeEmail.mockRejectedValueOnce(new Error("Resend: domain not verified"))
        const failed = await requestEmailChangeAction({ newEmail: "new@proton.me", moveForwarding: false })
        expect(failed.code).toBe("EMAIL_CHANGE_UNAVAILABLE")
        expect(failed.error).not.toContain("Resend")
    })
})
