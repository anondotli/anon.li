/** A password change ends with unlocking the vault again, which can hit the vault's rate limit. */
import { act, fireEvent, render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    readVaultApiData: vi.fn(),
    unlockWithPassword: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@/lib/auth/client", () => ({
    authClient: {
        useSession: () => ({ data: { user: { email: "u@example.com" }, session: { createdAt: new Date() } } }),
    },
}))
vi.mock("@/components/vault/vault-provider", () => ({
    useVault: () => ({ getVaultKey: () => ({}), unlockWithPassword: mocks.unlockWithPassword }),
}))
vi.mock("@/lib/vault/api.client", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/vault/api.client")>()),
    readVaultApiData: mocks.readVaultApiData,
}))
vi.mock("@/lib/vault/crypto", () => ({
    arrayBufferToBase64Url: () => "encoded",
    base64UrlToArrayBuffer: () => new ArrayBuffer(8),
    deriveAuthSecret: async () => new ArrayBuffer(32),
    derivePasswordKEK: async () => ({}),
    generateSalt: () => new Uint8Array(32),
    unwrapVaultKey: async () => ({}),
    wrapVaultKey: async () => new ArrayBuffer(48),
}))
vi.mock("@/lib/vault/sync", () => ({ broadcastVaultMessage: vi.fn() }))
vi.mock("@/lib/vault/trusted-browser", () => ({ clearTrustedBrowserState: async () => {} }))

import { PasswordSettings } from "@/components/vault/password-settings"
import { VaultApiError } from "@/lib/vault/api.client"

async function submit(button: string, fields: Record<string, string>) {
    for (const [label, value] of Object.entries(fields)) {
        fireEvent.change(screen.getByLabelText(label), { target: { value } })
    }
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: button }))
    })
}

it.each([
    [
        "says how long to wait",
        new VaultApiError("Too many attempts. Please try again in 12 minutes.", "RATE_LIMITED"),
        "Password changed, but your vault is locked. Too many attempts. Please try again in 12 minutes.",
    ],
    [
        "asks for the new password after any other failure",
        new TypeError("Failed to fetch"),
        "Password changed, but your vault is locked. Unlock it with your new password.",
    ],
])("%s", async (_name, failure, message) => {
    mocks.readVaultApiData.mockResolvedValue({ vaultGeneration: 2, vaultId: "vault-1" })
    mocks.unlockWithPassword.mockRejectedValue(failure)
    render(<PasswordSettings />)

    await submit("Next", { "Current password": "old-password-123" })
    await submit("Change password", {
        "New password": "new-password-123",
        "Confirm new password": "new-password-123",
    })

    expect(mocks.toast.warning).toHaveBeenCalledExactlyOnceWith(message)
    expect(mocks.toast.error).not.toHaveBeenCalled()
})
