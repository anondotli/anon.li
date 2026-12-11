/**
 * Account email-change emails: what each inbox is told, and that the address a
 * signed-in user typed can't be turned into a link inside an anon.li email.
 */
import { cleanup, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { EmailChangeConfirmationEmail } from "@/lib/email/templates/email-change-confirmation"
import { EmailChangeVerificationEmail } from "@/lib/email/templates/email-change-verification"
import { EmailChangedNoticeEmail } from "@/lib/email/templates/email-changed-notice"

// tests/setup.ts mocks @/lib/email/send globally; the send tests below use the real module.
vi.unmock("@/lib/email/send")

const send = vi.hoisted(() => vi.fn())
vi.mock("resend", () => ({
    Resend: class {
        emails = { send }
    },
}))

afterEach(() => {
    cleanup()
})

describe("email-change templates", () => {
    it("shows the current inbox the requested address, the link, and what to do if it wasn't them", () => {
        const { container } = render(
            <EmailChangeConfirmationEmail
                url="https://anon.li/api/auth/verify-email?token=t1"
                newEmail="new@proton.me"
            />,
        )

        expect(container.textContent).toContain("new@proton.me")
        expect(container.textContent).toContain("Didn't ask for this?")
        expect(container.textContent).toContain("expires in 1 hour")
        expect(container.querySelector('a[href="https://anon.li/api/auth/verify-email?token=t1"]')).not.toBeNull()
    })

    it("asks the new inbox to confirm, and says ignoring it changes nothing", () => {
        const { container } = render(
            <EmailChangeVerificationEmail url="https://anon.li/api/auth/verify-email?token=t2" />,
        )

        expect(container.textContent).toContain("Confirm your new email address")
        expect(container.textContent).toContain("nothing will change")
        expect(container.querySelector('a[href="https://anon.li/api/auth/verify-email?token=t2"]')).not.toBeNull()
    })

    it("tells the previous inbox where the account went and how to get help", () => {
        const { container } = render(<EmailChangedNoticeEmail newEmail="new@proton.me" supportEmail="hi@anon.li" />)

        expect(container.textContent).toContain("new@proton.me")
        expect(container.textContent).toContain("hi@anon.li")
    })
})

describe("email-change delivery", () => {
    beforeEach(() => {
        vi.resetModules()
        send.mockReset()
        vi.stubEnv("AUTH_RESEND_KEY", "re_test")
        vi.stubEnv("AUTH_SECRET", "unit-test-secret-with-at-least-thirty-two-chars")
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://anon.li")
    })

    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it("mails the confirmation to the current address with the requested address defanged", async () => {
        send.mockResolvedValue({ data: { id: "email_1" }, error: null })
        const { sendEmailChangeConfirmationEmail } = await import("@/lib/email/send")

        await sendEmailChangeConfirmationEmail(
            "old@example.com",
            "claim-prize.evil.example@attacker.example",
            "https://anon.li/api/auth/verify-email?token=t1",
        )

        const { to, subject, text, react } = send.mock.calls[0]![0] as {
            to: string
            subject: string
            text: string
            react: { props: { newEmail: string; url: string } }
        }
        expect(to).toBe("old@example.com")
        expect(subject).toBe("Confirm your anon.li email change")
        expect(react.props.url).toBe("https://anon.li/api/auth/verify-email?token=t1")
        expect(react.props.newEmail).not.toContain("evil.example")
        expect(react.props.newEmail.replace(/⁠/g, "")).toBe("claim-prize.evil.example@attacker.example")
        expect(text).toContain("https://anon.li/api/auth/verify-email?token=t1")
        expect(text).not.toContain("evil.example")
    })

    it("fails the request in production when a link can't be delivered", async () => {
        vi.stubEnv("NODE_ENV", "production")
        const error = { name: "application_error", message: "Resend unavailable" }
        send.mockResolvedValue({ data: null, error })
        const { sendEmailChangeConfirmationEmail, sendEmailChangeVerificationEmail } = await import("@/lib/email/send")

        await expect(sendEmailChangeConfirmationEmail("old@example.com", "new@example.com", "https://x")).rejects.toBe(
            error,
        )
        await expect(sendEmailChangeVerificationEmail("new@example.com", "https://x")).rejects.toBe(error)
    })

    it("sends the post-change notice to the previous address without throwing on failure", async () => {
        const error = { name: "validation_error", message: "Mailbox gone" }
        send.mockResolvedValue({ data: null, error })
        const { sendEmailChangedNoticeEmail } = await import("@/lib/email/send")

        await expect(sendEmailChangedNoticeEmail("old@example.com", "new@example.com")).resolves.toEqual({
            success: false,
            error,
        })
        const { to, react } = send.mock.calls[0]![0] as { to: string; react: { props: { supportEmail: string } } }
        expect(to).toBe("old@example.com")
        expect(react.props.supportEmail).toBe("hi@anon.li")
    })
})
