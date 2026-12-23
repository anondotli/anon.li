import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { WebAssemblyBlockedError } from "@/lib/crypto/webassembly"

const getVaultRuntime = vi.fn()
const setVaultRuntime = vi.fn()
const clearVaultRuntime = vi.fn()
const getVaultStorageSupport = vi.fn()
const clearTrustedBrowserState = vi.fn()
const getDeviceKey = vi.fn()
const readCapsule = vi.fn()
const persistTrustedBrowser = vi.fn()
const readVaultApiData = vi.fn()
const createVaultTabId = vi.fn(() => "tab-1")
const subscribeToVaultSync = vi.fn<(callback: unknown) => () => void>(() => () => {})
const broadcastVaultMessage = vi.fn()
const base64UrlToArrayBuffer = vi.fn(() => new ArrayBuffer(32))
const callBroadcastVaultMessage = broadcastVaultMessage as unknown as (message: unknown) => void
const callBase64UrlToArrayBuffer = base64UrlToArrayBuffer as unknown as (value: string) => ArrayBuffer
const derivePasswordKEK = vi.fn()
const sha256Base64Url = vi.fn()
const unwrapVaultKey = vi.fn()
const unwrapVaultManagedKey = vi.fn()
const wrapVaultManagedKey = vi.fn()
const clearOrgVaultKeyCache = vi.fn()
const useSession = vi.fn<() => { data: { session: { expiresAt: Date } } | null }>(() => ({ data: null }))
let syncCallback: ((message: unknown) => void) | null = null

/** A session expiry far enough out that the auto-lock never fires in a test. */
const farFutureSession = () => ({ data: { session: { expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) } } })

async function flushPromises() {
    await Promise.resolve()
    await Promise.resolve()
}

vi.mock("@/lib/vault/runtime", () => ({
    getVaultRuntime: () => getVaultRuntime(),
    setVaultRuntime: (key: CryptoKey, vaultGeneration: number, vaultId: string) =>
        setVaultRuntime(key, vaultGeneration, vaultId),
    clearVaultRuntime: () => clearVaultRuntime(),
}))

vi.mock("@/lib/vault/storage-support", () => ({
    getVaultStorageSupport: () => getVaultStorageSupport(),
}))

vi.mock("@/lib/vault/trusted-browser", () => ({
    clearTrustedBrowserState: () => clearTrustedBrowserState(),
    getDeviceKey: () => getDeviceKey(),
    readCapsule: () => readCapsule(),
}))

vi.mock("@/lib/vault/api.client", () => ({
    persistTrustedBrowser: (vaultKey: CryptoKey, vaultGeneration: number, vaultId: string) =>
        persistTrustedBrowser(vaultKey, vaultGeneration, vaultId),
    readVaultApiData: (input: string, init?: RequestInit) => readVaultApiData(input, init),
}))

vi.mock("@/lib/vault/sync", () => ({
    createVaultTabId: () => createVaultTabId(),
    subscribeToVaultSync: (callback: unknown) => subscribeToVaultSync(callback),
    broadcastVaultMessage: (message: unknown) => callBroadcastVaultMessage(message),
}))

vi.mock("@/lib/auth/client", () => ({
    authClient: { useSession: () => useSession() },
}))

vi.mock("@/lib/vault/org-vault.client", () => ({
    clearOrgVaultKeyCache: (organizationId?: string) => clearOrgVaultKeyCache(organizationId),
    ORG_KEY_REGRANT_REQUIRED_MESSAGE: "Your team key needs to be re-shared by an admin.",
    ORG_KEY_UNRECOVERABLE_MESSAGE: "Contact support.",
    getOrgKeyAccessState: vi.fn(),
    getOrgVaultKey: vi.fn(),
}))

vi.mock("@/lib/vault/crypto", () => ({
    base64UrlToArrayBuffer: (value: string) => callBase64UrlToArrayBuffer(value),
    derivePasswordKEK: (password: string, salt: string) => derivePasswordKEK(password, salt),
    sha256Base64Url: (value: string) => sha256Base64Url(value),
    unwrapVaultKey: (wrappedKey: ArrayBuffer, wrappingKey: CryptoKey) => unwrapVaultKey(wrappedKey, wrappingKey),
    unwrapVaultManagedKey: (wrappedKey: string, vaultKey: CryptoKey) => unwrapVaultManagedKey(wrappedKey, vaultKey),
    wrapVaultManagedKey: (rawKey: ArrayBuffer, vaultKey: CryptoKey) => wrapVaultManagedKey(rawKey, vaultKey),
}))

describe("VaultProvider", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        cleanup()
        syncCallback = null

        getVaultRuntime.mockReset()
        setVaultRuntime.mockReset()
        clearVaultRuntime.mockReset()
        getVaultStorageSupport.mockReset()
        clearTrustedBrowserState.mockReset()
        getDeviceKey.mockReset()
        readCapsule.mockReset()
        persistTrustedBrowser.mockReset()
        readVaultApiData.mockReset()
        createVaultTabId.mockClear()
        subscribeToVaultSync.mockClear()
        broadcastVaultMessage.mockReset()
        base64UrlToArrayBuffer.mockClear()
        derivePasswordKEK.mockReset()
        sha256Base64Url.mockReset()
        unwrapVaultKey.mockReset()
        unwrapVaultManagedKey.mockReset()
        wrapVaultManagedKey.mockReset()
        clearOrgVaultKeyCache.mockReset()
        useSession.mockReset()
        useSession.mockImplementation(farFutureSession)

        getVaultStorageSupport.mockReturnValue({
            cryptoSubtle: true,
            indexedDb: true,
            localStorage: true,
            trustedBrowser: true,
            vault: true,
        })
        subscribeToVaultSync.mockImplementation((callback: unknown) => {
            syncCallback = callback as (message: unknown) => void
            return () => {}
        })
    })

    afterEach(() => {
        cleanup()
        vi.runOnlyPendingTimers()
        vi.useRealTimers()
    })

    it("starts unlocked when the vault runtime is already present", async () => {
        getVaultRuntime.mockReturnValue({
            key: {} as CryptoKey,
            vaultGeneration: 3,
            vaultId: "vault-123",
        })

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const { status } = useVault()
            return <div>{status}</div>
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        expect(screen.getByText("unlocked")).toBeTruthy()
        expect(getDeviceKey).not.toHaveBeenCalled()
    })

    it("unlocks with matching password materials", async () => {
        const passwordKey = {} as CryptoKey
        const vaultKey = {} as CryptoKey
        getVaultRuntime.mockReturnValue({
            key: null,
            vaultGeneration: null,
            vaultId: null,
        })
        readCapsule.mockReturnValue(null)
        readVaultApiData.mockResolvedValue({
            vaultSalt: "vault-salt",
            passwordWrappedVaultKey: "wrapped-vault-key",
            vaultGeneration: 2,
            vaultId: "vault-123",
        })
        derivePasswordKEK.mockResolvedValue(passwordKey)
        unwrapVaultKey.mockResolvedValue(vaultKey)

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const context = useVault()
            return (
                <>
                    <div>{`${context.status}:${context.error ?? "none"}`}</div>
                    <button
                        type="button"
                        onClick={() => {
                            void context.unlockWithPassword("correct-password", { trustBrowser: false }).catch(() => {})
                        }}
                    >
                        Unlock test vault
                    </button>
                </>
            )
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        await act(async () => {
            await Promise.resolve()
        })

        fireEvent.click(screen.getByRole("button", { name: "Unlock test vault" }))
        await act(async () => {
            await flushPromises()
        })

        expect(screen.getByText("unlocked:none")).toBeTruthy()
        expect(readVaultApiData).toHaveBeenCalledWith("/api/vault/unlock", undefined)
        expect(derivePasswordKEK).toHaveBeenCalledWith("correct-password", "vault-salt")
        expect(base64UrlToArrayBuffer).toHaveBeenCalledWith("wrapped-vault-key")
        expect(unwrapVaultKey).toHaveBeenCalledWith(expect.any(ArrayBuffer), passwordKey)
        expect(setVaultRuntime).toHaveBeenCalledWith(vaultKey, 2, "vault-123")
    })

    it("still unlocks when cross-tab unlock broadcast fails", async () => {
        const passwordKey = {} as CryptoKey
        const vaultKey = {} as CryptoKey
        getVaultRuntime.mockReturnValue({
            key: null,
            vaultGeneration: null,
            vaultId: null,
        })
        readCapsule.mockReturnValue(null)
        readVaultApiData.mockResolvedValue({
            vaultSalt: "vault-salt",
            passwordWrappedVaultKey: "wrapped-vault-key",
            vaultGeneration: 2,
            vaultId: "vault-123",
        })
        derivePasswordKEK.mockResolvedValue(passwordKey)
        unwrapVaultKey.mockResolvedValue(vaultKey)
        broadcastVaultMessage.mockImplementation(() => {
            throw new Error("Broadcast unavailable")
        })

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const context = useVault()
            return (
                <>
                    <div>{`${context.status}:${context.error ?? "none"}`}</div>
                    <button
                        type="button"
                        onClick={() => {
                            void context.unlockWithPassword("correct-password", { trustBrowser: false }).catch(() => {})
                        }}
                    >
                        Unlock test vault
                    </button>
                </>
            )
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        await act(async () => {
            await Promise.resolve()
        })

        fireEvent.click(screen.getByRole("button", { name: "Unlock test vault" }))
        await act(async () => {
            await flushPromises()
        })

        expect(screen.getByText("unlocked:none")).toBeTruthy()
        expect(setVaultRuntime).toHaveBeenCalledWith(vaultKey, 2, "vault-123")
        expect(broadcastVaultMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                type: "VAULT_UNLOCKED",
            }),
        )
    })

    it("surfaces incorrect password only when password unwrap fails", async () => {
        const passwordKey = {} as CryptoKey
        getVaultRuntime.mockReturnValue({
            key: null,
            vaultGeneration: null,
            vaultId: null,
        })
        readCapsule.mockReturnValue(null)
        readVaultApiData.mockResolvedValue({
            vaultSalt: "vault-salt",
            passwordWrappedVaultKey: "wrapped-vault-key",
            vaultGeneration: 2,
            vaultId: "vault-123",
        })
        derivePasswordKEK.mockResolvedValue(passwordKey)
        unwrapVaultKey.mockRejectedValue(new Error("DataError"))

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const context = useVault()
            return (
                <>
                    <div>{`${context.status}:${context.error ?? "none"}`}</div>
                    <button
                        type="button"
                        onClick={() => {
                            void context.unlockWithPassword("wrong-password", { trustBrowser: false }).catch(() => {})
                        }}
                    >
                        Unlock test vault
                    </button>
                </>
            )
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        await act(async () => {
            await Promise.resolve()
        })

        fireEvent.click(screen.getByRole("button", { name: "Unlock test vault" }))
        await act(async () => {
            await flushPromises()
        })

        expect(screen.getByText("error:Incorrect password")).toBeTruthy()
        expect(clearVaultRuntime).toHaveBeenCalled()
        expect(setVaultRuntime).not.toHaveBeenCalled()
    })

    it("says so when the browser blocks WebAssembly instead of blaming the password", async () => {
        getVaultRuntime.mockReturnValue({
            key: null,
            vaultGeneration: null,
            vaultId: null,
        })
        readCapsule.mockReturnValue(null)
        readVaultApiData.mockResolvedValue({
            vaultSalt: "vault-salt",
            passwordWrappedVaultKey: "wrapped-vault-key",
            vaultGeneration: 2,
            vaultId: "vault-123",
        })
        const blocked = new WebAssemblyBlockedError()
        derivePasswordKEK.mockRejectedValue(blocked)

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const context = useVault()
            return (
                <>
                    <div>{`${context.status}:${context.error ?? "none"}`}</div>
                    <button
                        type="button"
                        onClick={() => {
                            void context.unlockWithPassword("wrong-password", { trustBrowser: false }).catch(() => {})
                        }}
                    >
                        Unlock test vault
                    </button>
                </>
            )
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        await act(async () => {
            await Promise.resolve()
        })

        fireEvent.click(screen.getByRole("button", { name: "Unlock test vault" }))
        await act(async () => {
            await flushPromises()
        })

        expect(screen.getByText(`error:${blocked.message}`)).toBeTruthy()
        expect(clearVaultRuntime).toHaveBeenCalled()
        expect(setVaultRuntime).not.toHaveBeenCalled()
    })

    it("falls back to locked if trusted-browser bootstrap hangs", async () => {
        getVaultRuntime.mockReturnValue({
            key: null,
            vaultGeneration: null,
            vaultId: null,
        })
        readCapsule.mockReturnValue({
            version: 2,
            deviceId: "device-1",
            vaultId: "vault-123",
            vaultGeneration: 1,
            wrappedVaultKey: "wrapped-vault-key",
            expiresAt: Date.now() + 60_000,
        })
        getDeviceKey.mockReturnValue(new Promise(() => {}))

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const { status } = useVault()
            return <div>{status}</div>
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        expect(screen.getByText("unlocking")).toBeTruthy()

        await act(async () => {
            vi.advanceTimersByTime(5_000)
            await Promise.resolve()
        })

        expect(screen.getByText("locked")).toBeTruthy()
        expect(clearVaultRuntime).toHaveBeenCalled()
    })

    it("auto-locks when the login session expires", async () => {
        getVaultRuntime.mockReturnValue({
            key: {} as CryptoKey,
            vaultGeneration: 3,
            vaultId: "vault-123",
        })
        useSession.mockReturnValue({
            data: { session: { expiresAt: new Date(Date.now() + 5 * 60 * 1000) } },
        })

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const { status } = useVault()
            return <div>{status}</div>
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        expect(screen.getByText("unlocked")).toBeTruthy()

        // Still unlocked while the session is valid.
        await act(async () => {
            vi.advanceTimersByTime(4 * 60 * 1000)
            await Promise.resolve()
        })
        expect(screen.getByText("unlocked")).toBeTruthy()

        // Past the session expiry → vault locks.
        await act(async () => {
            vi.advanceTimersByTime(2 * 60 * 1000)
            await Promise.resolve()
        })

        expect(screen.getByText("locked")).toBeTruthy()
        expect(clearVaultRuntime).toHaveBeenCalled()
        expect(broadcastVaultMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                type: "VAULT_LOCKED",
            }),
        )
    })

    it("stays unlocked through inactivity while the session is still valid", async () => {
        getVaultRuntime.mockReturnValue({
            key: {} as CryptoKey,
            vaultGeneration: 3,
            vaultId: "vault-123",
        })
        // Default mock = far-future session expiry.

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const { status } = useVault()
            return <div>{status}</div>
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        expect(screen.getByText("unlocked")).toBeTruthy()

        // Well past the old 30-minute idle window — no longer locks on idle.
        await act(async () => {
            vi.advanceTimersByTime(2 * 60 * 60 * 1000)
            await Promise.resolve()
        })

        expect(screen.getByText("unlocked")).toBeTruthy()
        expect(clearVaultRuntime).not.toHaveBeenCalled()
    })

    it("unlocks after a sync message from another tab when trusted-browser data is available", async () => {
        getVaultRuntime.mockReturnValue({
            key: null,
            vaultGeneration: null,
            vaultId: null,
        })
        readCapsule.mockReturnValueOnce(null)
        readCapsule.mockReturnValue({
            version: 2,
            deviceId: "device-1",
            vaultId: "vault-123",
            vaultGeneration: 4,
            wrappedVaultKey: "wrapped-vault-key",
            expiresAt: Date.now() + 60_000,
        })
        getDeviceKey.mockResolvedValue({} as CryptoKey)
        readVaultApiData.mockResolvedValue({
            vaultId: "vault-123",
            vaultGeneration: 4,
            hasVault: true,
        })
        unwrapVaultKey.mockResolvedValue({} as CryptoKey)

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const { status } = useVault()
            return <div>{status}</div>
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        await act(async () => {
            await Promise.resolve()
        })

        expect(screen.getByText("locked")).toBeTruthy()

        await act(async () => {
            syncCallback?.({
                type: "VAULT_UNLOCKED",
                vaultGeneration: 4,
                vaultId: "vault-123",
                timestamp: Date.now(),
                source: "tab-2",
            })
            await Promise.resolve()
        })

        expect(screen.getByText("unlocked")).toBeTruthy()
        expect(setVaultRuntime).toHaveBeenCalledWith(expect.anything(), 4, "vault-123")
    })

    it("clears stale trusted-browser state and stays locked when no capsule is available", async () => {
        getVaultRuntime.mockReturnValue({
            key: null,
            vaultGeneration: null,
            vaultId: null,
        })
        readCapsule.mockReturnValue(null)

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const { status } = useVault()
            return <div>{status}</div>
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        await act(async () => {
            await Promise.resolve()
        })

        expect(screen.getByText("locked")).toBeTruthy()
        expect(getDeviceKey).not.toHaveBeenCalled()
        expect(clearVaultRuntime).toHaveBeenCalled()
    })

    it("re-locks and updates generation when another tab rotates the vault", async () => {
        getVaultRuntime.mockReturnValue({
            key: {} as CryptoKey,
            vaultGeneration: 1,
            vaultId: "vault-123",
        })

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const { status, vaultGeneration } = useVault()
            return <div>{`${status}:${vaultGeneration ?? "none"}`}</div>
        }

        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        expect(screen.getByText("unlocked:1")).toBeTruthy()

        await act(async () => {
            syncCallback?.({
                type: "VAULT_ROTATED",
                vaultGeneration: 2,
                vaultId: "vault-123",
                timestamp: Date.now(),
                source: "tab-2",
            })
            await Promise.resolve()
        })

        expect(screen.getByText("locked:2")).toBeTruthy()
        expect(clearTrustedBrowserState).toHaveBeenCalled()
        expect(clearVaultRuntime).toHaveBeenCalled()
    })
    describe("trusted-browser auto-unlock failure handling", () => {
        const capsule = {
            version: 2,
            deviceId: "device-1",
            vaultId: "vault-123",
            vaultGeneration: 4,
            wrappedVaultKey: "wrapped-vault-key",
            expiresAt: Date.now() + 60_000,
        }

        async function renderProvider() {
            const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
            function Probe() {
                const { status } = useVault()
                return <div>{status}</div>
            }
            render(
                <VaultProvider>
                    <Probe />
                </VaultProvider>,
            )
            await act(async () => {
                await flushPromises()
                await flushPromises()
            })
        }

        beforeEach(() => {
            getVaultRuntime.mockReturnValue({ key: null, vaultGeneration: null, vaultId: null })
            readCapsule.mockReturnValue(capsule)
            getDeviceKey.mockResolvedValue({} as CryptoKey)
        })

        it("keeps local trust on a transient validation failure (network / 429 / 5xx)", async () => {
            readVaultApiData.mockRejectedValue(new Error("Request failed"))

            await renderProvider()

            expect(screen.getByText("locked")).toBeTruthy()
            expect(clearTrustedBrowserState).not.toHaveBeenCalled()
        })

        it("clears local trust when the server vault no longer matches the capsule", async () => {
            readVaultApiData.mockResolvedValue({ vaultId: "vault-123", vaultGeneration: 5, hasVault: true })

            await renderProvider()

            expect(screen.getByText("locked")).toBeTruthy()
            expect(clearTrustedBrowserState).toHaveBeenCalled()
        })

        it("clears local trust when the capsule does not unwrap under the device key", async () => {
            readVaultApiData.mockResolvedValue({ vaultId: "vault-123", vaultGeneration: 4, hasVault: true })
            unwrapVaultKey.mockRejectedValue(new DOMException("bad key", "OperationError"))

            await renderProvider()

            expect(screen.getByText("locked")).toBeTruthy()
            expect(clearTrustedBrowserState).toHaveBeenCalled()
        })
    })

    it("drops cached org vault keys when another tab locks the vault", async () => {
        getVaultRuntime.mockReturnValue({ key: {} as CryptoKey, vaultGeneration: 1, vaultId: "vault-123" })

        const { VaultProvider, useVault } = await import("@/components/vault/vault-provider")
        function Probe() {
            const { status } = useVault()
            return <div>{status}</div>
        }
        render(
            <VaultProvider>
                <Probe />
            </VaultProvider>,
        )

        await act(async () => {
            syncCallback?.({ type: "VAULT_LOCKED", timestamp: Date.now(), source: "tab-2" })
            await Promise.resolve()
        })

        expect(screen.getByText("locked")).toBeTruthy()
        expect(clearOrgVaultKeyCache).toHaveBeenCalled()
    })
})
