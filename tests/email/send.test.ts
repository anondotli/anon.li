import { beforeEach, describe, expect, it, vi } from "vitest"

// tests/setup.ts mocks @/lib/email/send globally; this file tests the real module.
vi.unmock("@/lib/email/send")

const send = vi.hoisted(() => vi.fn())
vi.mock("resend", () => ({
    Resend: class {
        emails = { send }
    },
}))

describe("email delivery", () => {
    beforeEach(() => {
        vi.resetModules()
        send.mockReset()
        vi.stubEnv("AUTH_RESEND_KEY", "re_test")
        vi.stubEnv("AUTH_SECRET", "unit-test-secret-with-at-least-thirty-two-chars")
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://anon.li")
    })

    it("sends growth emails with an idempotency key and one-click unsubscribe headers", async () => {
        send.mockResolvedValue({ data: { id: "email_1" }, error: null })
        const { sendDripDay3Email } = await import("@/lib/email/send")

        await expect(sendDripDay3Email("user@example.com", "user_1")).resolves.toEqual({
            success: true,
            data: { id: "email_1" },
        })

        const [message, options] = send.mock.calls[0]!
        expect(message).toMatchObject({
            to: "user@example.com",
            subject: "Send a file with end-to-end encryption",
            headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        })
        expect(message.headers["List-Unsubscribe"]).toMatch(/^<https:\/\/anon\.li\/.+>$/)
        expect(options).toEqual({ idempotencyKey: "drip-day-3/user_1", signal: expect.any(AbortSignal) })
    })

    it("reports a failed send when Resend never answers", async () => {
        // AbortSignal.timeout runs on its own clock; stand in for its 15 seconds.
        const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort(new Error("timed out")))
        send.mockImplementation(async (_message, options: { signal: AbortSignal }) => {
            options.signal.throwIfAborted()
            return new Promise(() => {})
        })
        const { sendDomainDeletedEmail } = await import("@/lib/email/send")

        await expect(sendDomainDeletedEmail("user@example.com", "example.com")).resolves.toMatchObject({
            success: false,
        })
        expect(timeout).toHaveBeenCalledWith(15_000)
        timeout.mockRestore()
    })

    it("returns API errors instead of throwing for ordinary notifications", async () => {
        const error = { name: "validation_error", message: "Invalid `to` field" }
        send.mockResolvedValue({ data: null, error })
        const { sendDomainDeletedEmail } = await import("@/lib/email/send")

        await expect(sendDomainDeletedEmail("user@example.com", "example.com")).resolves.toEqual({
            success: false,
            error,
        })
    })

    it("propagates failures for sends the caller must handle", async () => {
        const error = { name: "rate_limit_exceeded", message: "Too many requests" }
        send.mockResolvedValue({ data: null, error })
        const { sendOrganizationInvitationEmail } = await import("@/lib/email/send")

        await expect(sendOrganizationInvitationEmail("a@example.com", "https://x", "Org", "Inviter")).rejects.toBe(
            error,
        )
    })

    it("defangs user-controlled names in subjects", async () => {
        send.mockResolvedValue({ data: { id: "email_2" }, error: null })
        const { sendDropSharedEmail } = await import("@/lib/email/send")

        await sendDropSharedEmail("r@example.com", "https://anon.li/d/1?r=t", "evil.com", false)

        expect(send.mock.calls[0]![0].subject).not.toContain("evil.com")
    })

    it("defangs a user-controlled form title in the submission notification", async () => {
        send.mockResolvedValue({ data: { id: "email_3" }, error: null })
        const { sendFormSubmissionEmail } = await import("@/lib/email/send")

        await sendFormSubmissionEmail("owner@example.com", {
            formTitle: "Claim your prize at evil.com\r\nBcc: victim@example.com\u202e",
            submissionId: "sub-1",
            dashboardUrl: "https://anon.li/dashboard/form/form-1",
        })

        const { subject, react } = send.mock.calls[0]![0] as {
            subject: string
            react: { props: { formTitle: string } }
        }
        expect(subject).not.toMatch(/[\r\n\u202e]/)
        expect(subject).not.toContain("evil.com")
        expect(react.props.formTitle).not.toContain("evil.com")
        expect(react.props.formTitle).not.toMatch(/[\r\n\u202e]/)
        expect(react.props.formTitle).toContain("Claim your prize")
    })

    it("renders the drop download time in UTC", async () => {
        send.mockResolvedValue({ data: { id: "email_4" }, error: null })
        const { sendDropAccessedEmail } = await import("@/lib/email/send")

        await sendDropAccessedEmail("owner@example.com", 2)

        const { react } = send.mock.calls[0]![0] as {
            react: { props: { downloadCount: number; downloadTime: string } }
        }
        expect(react.props.downloadCount).toBe(2)
        expect(react.props.downloadTime).toMatch(/GMT$/)
    })
})
