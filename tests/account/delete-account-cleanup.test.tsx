/**
 *
 * After a successful account deletion the browser must forget its vault trust
 * (capsule + device key), drop in-memory keys, and tell other tabs to sign out
 * — the same local cleanup sign-out does. Deletion needs a recent sign-in, so
 * the dialog offers one instead of a dead-end error.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    deleteAccountAction: vi.fn(),
    useSession: vi.fn(),
    clearVaultForSignOut: vi.fn(),
    signOutWithVaultCleanup: vi.fn(),
    clearVaultRuntime: vi.fn(),
    clearOrgVaultKeyCache: vi.fn(),
    replace: vi.fn(),
}))

vi.mock("@/actions/settings", () => ({ deleteAccountAction: mocks.deleteAccountAction }))
vi.mock("@/lib/auth/client", () => ({ authClient: { useSession: mocks.useSession } }))
vi.mock("@/lib/vault/api.client", () => ({
    clearVaultForSignOut: mocks.clearVaultForSignOut,
    signOutWithVaultCleanup: mocks.signOutWithVaultCleanup,
}))
vi.mock("@/lib/vault/runtime", () => ({ clearVaultRuntime: mocks.clearVaultRuntime }))
vi.mock("@/lib/vault/org-vault.client", () => ({ clearOrgVaultKeyCache: mocks.clearOrgVaultKeyCache }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { DeleteAccountSection } from "@/app/(dashboard)/dashboard/settings/delete-account"

const originalLocation = window.location

const sessionCreatedAgo = (ms: number) => ({ data: { session: { createdAt: new Date(Date.now() - ms) } } })

async function confirmDeletion() {
    render(<DeleteAccountSection />)
    fireEvent.click(screen.getByRole("button", { name: /delete/i }))
    fireEvent.change(await screen.findByPlaceholderText("Type DELETE here"), { target: { value: "DELETE" } })
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Delete Account" }))
    })
}

describe("DeleteAccountSection", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.useSession.mockReturnValue(sessionCreatedAgo(60_000))
        mocks.clearVaultForSignOut.mockResolvedValue(undefined)
        Object.defineProperty(window, "location", {
            configurable: true,
            value: { ...originalLocation, replace: mocks.replace },
        })
    })

    afterEach(() => {
        cleanup()
        Object.defineProperty(window, "location", { configurable: true, value: originalLocation })
    })

    it("clears local vault state and signs other tabs out after deletion", async () => {
        mocks.deleteAccountAction.mockResolvedValue({ success: true })

        await confirmDeletion()

        expect(mocks.clearVaultRuntime).toHaveBeenCalled()
        expect(mocks.clearOrgVaultKeyCache).toHaveBeenCalled()
        expect(mocks.clearVaultForSignOut).toHaveBeenCalledWith("delete-account")
        expect(mocks.replace).toHaveBeenCalledWith("/")
    })

    it("keeps vault state when deletion fails", async () => {
        mocks.deleteAccountAction.mockResolvedValue({ error: "nope" })

        await confirmDeletion()

        expect(mocks.clearVaultForSignOut).not.toHaveBeenCalled()
        expect(mocks.replace).not.toHaveBeenCalled()
    })

    it("asks to sign in again up front when the session is old", async () => {
        mocks.useSession.mockReturnValue(sessionCreatedAgo(5 * 60 * 60 * 1000))
        render(<DeleteAccountSection />)
        fireEvent.click(screen.getByRole("button", { name: /delete/i }))

        fireEvent.click(await screen.findByRole("button", { name: "Sign in again" }))

        expect(screen.queryByPlaceholderText("Type DELETE here")).toBeNull()
        expect(mocks.signOutWithVaultCleanup).toHaveBeenCalledWith(
            "delete-account-reauth",
            "/login?callbackUrl=%2Fdashboard%2Fsettings",
        )
    })

    it("offers a new sign-in when the server finds the session too old", async () => {
        mocks.deleteAccountAction.mockResolvedValue({ error: "Sign in again", code: "SESSION_NOT_FRESH" })

        await confirmDeletion()

        expect(screen.getByRole("button", { name: "Sign in again" })).toBeTruthy()
        expect(mocks.clearVaultForSignOut).not.toHaveBeenCalled()
    })
})
