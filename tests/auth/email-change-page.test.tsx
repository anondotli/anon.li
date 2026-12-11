import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({
    getSession: vi.fn(),
    getAccountEmailForwarding: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({ getSession: m.getSession }))
vi.mock("@/lib/services/account-email", () => ({ getAccountEmailForwarding: m.getAccountEmailForwarding }))

import EmailChangePage from "@/app/(auth)/email-change/page"

async function renderPage(searchParams: Record<string, string | string[]>) {
    render(await EmailChangePage({ searchParams: Promise.resolve(searchParams) }))
}

function session(overrides: { twoFactorEnabled?: boolean; twoFactorVerified?: boolean } = {}) {
    return {
        user: { id: "user-1", email: "new@proton.me", twoFactorEnabled: overrides.twoFactorEnabled ?? false },
        twoFactorVerified: overrides.twoFactorVerified ?? false,
    }
}

describe("email-change landing page", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        m.getSession.mockResolvedValue(null)
        m.getAccountEmailForwarding.mockResolvedValue({
            accountEmailIsRecipient: true,
            defaultRecipientEmail: "new@proton.me",
        })
    })

    afterEach(() => cleanup())

    it("tells the user to check the new inbox after the first link", async () => {
        await renderPage({ step: "confirmed" })
        expect(screen.getByText("Check your new inbox")).toBeTruthy()
    })

    it("confirms a completed change to a signed-in user", async () => {
        m.getSession.mockResolvedValue(session())
        await renderPage({ step: "complete" })

        expect(screen.getByText("Email address updated")).toBeTruthy()
        expect(screen.getByText("new@proton.me")).toBeTruthy()
        expect(screen.queryByText(/still forward to/)).toBeNull()
    })

    it("points out when new aliases still forward somewhere else", async () => {
        m.getSession.mockResolvedValue(session())
        m.getAccountEmailForwarding.mockResolvedValue({
            accountEmailIsRecipient: false,
            defaultRecipientEmail: "old@example.com",
        })
        await renderPage({ step: "complete" })

        expect(screen.getByText("old@example.com")).toBeTruthy()
        expect(screen.getByRole("link", { name: "Recipients" }).getAttribute("href")).toBe(
            "/dashboard/alias/recipients",
        )
    })

    it("sends signed-out and pending-2FA visitors to sign in without account details", async () => {
        await renderPage({ step: "complete" })
        expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login")

        cleanup()
        m.getSession.mockResolvedValue(session({ twoFactorEnabled: true, twoFactorVerified: false }))
        await renderPage({ step: "complete" })
        expect(screen.queryByText("new@proton.me")).toBeNull()
        expect(m.getAccountEmailForwarding).not.toHaveBeenCalled()
    })

    it("explains known errors, even when a step is also present", async () => {
        await renderPage({ step: "confirmed", error: "TOKEN_EXPIRED" })
        expect(screen.getByText("Link expired")).toBeTruthy()

        cleanup()
        await renderPage({ error: "EMAIL_UNAVAILABLE" })
        expect(screen.getByText("Address unavailable")).toBeTruthy()

        cleanup()
        await renderPage({ error: "INVALID_USER" })
        expect(screen.getByText("Signed in to another account")).toBeTruthy()
    })

    it("never echoes an unknown error code or step", async () => {
        const { container } = render(
            await EmailChangePage({ searchParams: Promise.resolve({ error: "<b>phish</b> call +1 555" }) }),
        )
        expect(screen.getByText("Invalid link")).toBeTruthy()
        expect(container.textContent).not.toContain("phish")

        cleanup()
        await renderPage({ step: ["complete", "x"], error: [] })
        expect(screen.getByText("Email address updated")).toBeTruthy()

        cleanup()
        await renderPage({})
        expect(screen.getByText("Invalid link")).toBeTruthy()
    })
})
