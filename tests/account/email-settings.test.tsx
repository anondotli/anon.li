import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
    requestEmailChangeAction: vi.fn(),
    signOutWithVaultCleanup: vi.fn(),
}))

vi.mock("@/actions/account-email", () => ({ requestEmailChangeAction: m.requestEmailChangeAction }))
vi.mock("@/lib/vault/api.client", () => ({ signOutWithVaultCleanup: m.signOutWithVaultCleanup }))

import { EmailSettings, type EmailSettingsProps } from "@/app/(dashboard)/dashboard/settings/email-settings"

function renderSettings(overrides: Partial<EmailSettingsProps> = {}) {
    return render(
        <EmailSettings
            email="old@example.com"
            emailVerified
            sessionCreatedAt={new Date().toISOString()}
            accountEmailIsRecipient
            {...overrides}
        />,
    )
}

async function submitNewEmail(value: string) {
    fireEvent.change(screen.getByLabelText("New email address"), { target: { value } })
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /send confirmation/i }))
    })
}

describe("EmailSettings", () => {
    beforeEach(() => {
        // Radix Switch measures itself with a ResizeObserver it constructs with `new`.
        class ResizeObserverMock {
            observe() {}
            unobserve() {}
            disconnect() {}
        }
        globalThis.ResizeObserver = ResizeObserverMock as typeof ResizeObserver
        vi.clearAllMocks()
        m.requestEmailChangeAction.mockResolvedValue({
            success: true,
            data: { confirmationSentTo: "old@example.com" },
        })
    })

    afterEach(() => cleanup())

    it("shows the current address and requires it to be verified before a change", () => {
        renderSettings({ emailVerified: false })

        expect(screen.getByLabelText("Email Address")).toHaveProperty("value", "old@example.com")
        expect(screen.getByRole("button", { name: "Change" })).toHaveProperty("disabled", true)
        expect(screen.getByText(/verify this address before changing it/i)).toBeTruthy()
    })

    it("sends the request and explains both confirmation steps", async () => {
        renderSettings()
        fireEvent.click(screen.getByRole("button", { name: "Change" }))
        await submitNewEmail("New@Proton.me")

        expect(m.requestEmailChangeAction).toHaveBeenCalledWith({ newEmail: "New@Proton.me", moveForwarding: true })
        expect(screen.getByText("Check your inbox")).toBeTruthy()
        expect(screen.getByText("new@proton.me", { selector: "strong" })).toBeTruthy()
    })

    it("lets the user keep forwarding at the old address", async () => {
        renderSettings()
        fireEvent.click(screen.getByRole("button", { name: "Change" }))
        fireEvent.click(screen.getByRole("switch", { name: /forward my aliases/i }))
        await submitNewEmail("new@proton.me")

        expect(m.requestEmailChangeAction).toHaveBeenCalledWith({ newEmail: "new@proton.me", moveForwarding: false })
    })

    it("only offers to move forwarding when the account email is a recipient", async () => {
        renderSettings({ accountEmailIsRecipient: false })
        fireEvent.click(screen.getByRole("button", { name: "Change" }))

        expect(screen.queryByRole("switch")).toBeNull()
        await submitNewEmail("new@proton.me")
        expect(m.requestEmailChangeAction).toHaveBeenCalledWith({ newEmail: "new@proton.me", moveForwarding: false })
    })

    it("asks a stale session to sign in again before showing the form", () => {
        renderSettings({ sessionCreatedAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString() })
        fireEvent.click(screen.getByRole("button", { name: "Change" }))

        expect(screen.queryByLabelText("New email address")).toBeNull()
        fireEvent.click(screen.getByRole("button", { name: "Sign in again" }))
        expect(m.signOutWithVaultCleanup).toHaveBeenCalledWith(
            "email-settings-reauth",
            "/login?callbackUrl=%2Fdashboard%2Fsettings",
        )
    })

    it("switches to the sign-in prompt when the server says the session is too old", async () => {
        m.requestEmailChangeAction.mockResolvedValue({ error: "Sign in again", code: "SESSION_NOT_FRESH" })
        renderSettings()
        fireEvent.click(screen.getByRole("button", { name: "Change" }))
        await submitNewEmail("new@proton.me")

        expect(screen.getByText("Sign in again to continue")).toBeTruthy()
    })

    it("keeps the form open with the server's message on other errors", async () => {
        m.requestEmailChangeAction.mockResolvedValue({
            error: "Use an inbox outside anon.li.",
            code: "INVALID_NEW_EMAIL",
        })
        renderSettings()
        fireEvent.click(screen.getByRole("button", { name: "Change" }))
        await submitNewEmail("me@anon.li")

        expect(screen.getByRole("alert").textContent).toBe("Use an inbox outside anon.li.")
        expect(screen.getByLabelText("New email address")).toHaveProperty("value", "me@anon.li")
    })
})
