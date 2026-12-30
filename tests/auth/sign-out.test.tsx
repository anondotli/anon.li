/**
 *
 * Signing out has to either end the session or say that it didn't: someone on a
 * shared computer must not walk away from a session that is still valid.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    signOut: vi.fn(),
    clearTrustedBrowserState: vi.fn(),
    toastError: vi.fn(),
    replace: vi.fn(),
}))

vi.mock("posthog-js", () => ({ default: { reset: vi.fn() } }))
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }))
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut: mocks.signOut } }))
vi.mock("@/lib/vault/sync", () => ({ broadcastVaultMessage: vi.fn() }))
vi.mock("@/lib/vault/trusted-browser", () => ({
    clearTrustedBrowserState: mocks.clearTrustedBrowserState,
    getDeviceKey: vi.fn(),
    readCapsule: vi.fn(),
    storeCapsule: vi.fn(),
    storeDeviceKey: vi.fn(),
}))

import { signOutWithVaultCleanup } from "@/lib/vault/api.client"

const originalLocation = window.location

beforeEach(() => {
    vi.clearAllMocks()
    mocks.clearTrustedBrowserState.mockResolvedValue(undefined)
    Object.defineProperty(window, "location", {
        configurable: true,
        value: { ...originalLocation, replace: mocks.replace },
    })
})
afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: originalLocation })
})

describe("signOutWithVaultCleanup", () => {
    it("leaves for the destination once the server confirms", async () => {
        mocks.signOut.mockResolvedValue({ data: { success: true }, error: null })

        await signOutWithVaultCleanup("user-nav", "/login")

        expect(mocks.clearTrustedBrowserState).toHaveBeenCalled()
        expect(mocks.replace).toHaveBeenCalledWith("/login")
        expect(mocks.toastError).not.toHaveBeenCalled()
    })

    it.each([
        ["the request fails", () => mocks.signOut.mockRejectedValue(new TypeError("Failed to fetch"))],
        ["the server answers with an error", () => mocks.signOut.mockResolvedValue({ error: { status: 500 } })],
    ])("stays and says so when %s", async (_case, arrange) => {
        arrange()

        await signOutWithVaultCleanup("user-nav")

        expect(mocks.replace).not.toHaveBeenCalled()
        expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining("You're still signed in"))
    })
})
