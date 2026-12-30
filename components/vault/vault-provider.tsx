"use client"

import * as React from "react"

import { authClient } from "@/lib/auth/client"
import { isVaultRateLimited, persistTrustedBrowser, readVaultApiData } from "@/lib/vault/api.client"
import {
    base64UrlToArrayBuffer,
    derivePasswordKEK,
    unwrapVaultKey,
    unwrapVaultManagedKey,
    wrapVaultManagedKey,
} from "@/lib/vault/crypto"
import { ensureIdentityKeypair } from "@/lib/vault/identity-keys.client"
import { TEAM_KEY_MISSING_MESSAGE } from "@/lib/vault/messages"
import {
    clearOrgVaultKeyCache,
    getOrgKeyAccessState,
    getOrgVaultKey,
    ORG_KEY_REGRANT_REQUIRED_MESSAGE,
    ORG_KEY_UNRECOVERABLE_MESSAGE,
} from "@/lib/vault/org-vault.client"
import { getVaultRuntime, setVaultRuntime, clearVaultRuntime } from "@/lib/vault/runtime"
import { getVaultStorageSupport } from "@/lib/vault/storage-support"
import { broadcastVaultMessage, createVaultTabId, subscribeToVaultSync, type VaultSyncMessage } from "@/lib/vault/sync"
import { clearTrustedBrowserState, getDeviceKey, readCapsule } from "@/lib/vault/trusted-browser"

type VaultStatus = "locked" | "unlocking" | "unlocked" | "error"

const TRUSTED_BROWSER_BOOTSTRAP_TIMEOUT_MS = 5_000
/** setTimeout delays above this overflow its signed 32-bit range and fire immediately. */
const MAX_TIMEOUT_MS = 2_147_483_647

class TimeoutError extends Error {
    constructor(message: string) {
        super(message)
        this.name = "TimeoutError"
    }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => {
            reject(new TimeoutError(message))
        }, timeoutMs)

        promise.then(
            (value) => {
                window.clearTimeout(timer)
                resolve(value)
            },
            (error) => {
                window.clearTimeout(timer)
                reject(error)
            },
        )
    })
}

interface VaultIdentity {
    hasVault: boolean
    vaultId: string | null
    vaultGeneration: number | null
}

/** The vault the server has now, to tell whether this browser's trust still belongs to it. */
async function readCurrentVault(): Promise<VaultIdentity> {
    try {
        return await readVaultApiData<VaultIdentity>("/api/vault/migration-status")
    } catch (error) {
        if (!isVaultRateLimited(error)) throw error
        // The unlock route has its own limit and names the vault too. Asking for the
        // password instead would cost the same request.
        const materials = await readVaultApiData<{ vaultId: string; vaultGeneration: number }>("/api/vault/unlock")
        return { hasVault: true, vaultId: materials.vaultId, vaultGeneration: materials.vaultGeneration }
    }
}

interface UnlockOptions {
    trustBrowser?: boolean
}

interface VaultContextValue {
    status: VaultStatus
    error: string | null
    vaultGeneration: number | null
    vaultId: string | null
    unlockWithPassword: (password: string, options?: UnlockOptions) => Promise<void>
    wrapDropKey: (rawKey: ArrayBuffer) => Promise<string>
    unwrapDropKey: (wrappedKey: string) => Promise<CryptoKey>
    /**
     * Wrap a resource key to a team's shared org vault key (org shared-E2EE), so
     * every granted member can open it. Returns the wrapped key + which org key
     * it was wrapped with. Throws if the caller isn't granted yet.
     */
    wrapDropKeyForOrg: (
        rawKey: ArrayBuffer,
        organizationId: string,
    ) => Promise<{ wrappedKey: string; orgKeyGeneration: number; orgKeyOrganizationId: string }>
    /** Unwrap a key that was wrapped to a team's org vault key (Drop). */
    unwrapOrgManagedKey: (wrappedKey: string, organizationId: string) => Promise<CryptoKey>
    /**
     * Recover the raw org vault key handle for a team (or null if the caller
     * isn't granted yet). Used for Form owner keys, which wrap an arbitrary
     * payload (the form private key) with wrapVaultPayload rather than AES-KW.
     */
    getOrgVaultKeyHandle: (organizationId: string) => Promise<{ key: CryptoKey; generation: number } | null>
    getVaultKey: () => CryptoKey | null
}

const VaultContext = React.createContext<VaultContextValue | null>(null)

export function VaultProvider({ children }: { children: React.ReactNode }) {
    const [status, setStatus] = React.useState<VaultStatus>(() => {
        const runtime = getVaultRuntime()
        return runtime.key && runtime.vaultGeneration && runtime.vaultId ? "unlocked" : "unlocking"
    })
    const [error, setError] = React.useState<string | null>(null)
    const [vaultGeneration, setVaultGeneration] = React.useState<number | null>(() => getVaultRuntime().vaultGeneration)
    const [vaultId, setVaultId] = React.useState<string | null>(() => getVaultRuntime().vaultId)
    const [tabId] = React.useState(createVaultTabId)
    const statusRef = React.useRef(status)
    const lockRef = React.useRef(() => {})

    // Live login session — its expiry drives the vault auto-lock below.
    const { data: sessionData } = authClient.useSession()
    const sessionExpiresAtMs = React.useMemo(() => {
        const raw = sessionData?.session?.expiresAt
        if (!raw) return null
        const ms = new Date(raw).getTime()
        return Number.isNaN(ms) ? null : ms
    }, [sessionData?.session?.expiresAt])

    React.useEffect(() => {
        statusRef.current = status
    }, [status])

    const finishUnlock = React.useCallback(
        async (vaultKey: CryptoKey, nextVaultGeneration: number, nextVaultId: string, options?: UnlockOptions) => {
            setVaultRuntime(vaultKey, nextVaultGeneration, nextVaultId)
            setVaultGeneration(nextVaultGeneration)
            setVaultId(nextVaultId)
            setStatus("unlocked")
            setError(null)

            if (options?.trustBrowser && getVaultStorageSupport().trustedBrowser) {
                try {
                    await persistTrustedBrowser(vaultKey, nextVaultGeneration, nextVaultId)
                } catch {
                    // Unlock should still succeed even if local browser trust persistence fails.
                }
            }

            try {
                broadcastVaultMessage({
                    type: "VAULT_UNLOCKED",
                    vaultGeneration: nextVaultGeneration,
                    vaultId: nextVaultId,
                    timestamp: Date.now(),
                    source: tabId,
                })
            } catch {
                // Unlock should not fail if cross-tab sync is unavailable.
            }
        },
        [tabId],
    )

    const setLockedState = React.useCallback(() => {
        clearVaultRuntime()
        clearOrgVaultKeyCache()
        setVaultGeneration(null)
        setVaultId(null)
        setStatus("locked")
        setError(null)
    }, [])

    const attemptTrustedBrowserUnlock = React.useCallback(async () => {
        const runtime = getVaultRuntime()
        if (runtime.key && runtime.vaultGeneration && runtime.vaultId) {
            await Promise.resolve()
            setVaultGeneration(runtime.vaultGeneration)
            setVaultId(runtime.vaultId)
            setStatus("unlocked")
            setError(null)
            return true
        }

        const support = getVaultStorageSupport()
        if (!support.vault) {
            await Promise.resolve()
            setStatus("error")
            setError("This browser does not support the secure vault requirements.")
            return false
        }

        if (!support.trustedBrowser) {
            await Promise.resolve()
            setStatus("locked")
            setError(null)
            return false
        }

        const capsule = readCapsule()
        if (!capsule) {
            await Promise.resolve()
            setLockedState()
            return false
        }

        let deviceKeyPromise: Promise<CryptoKey | null>
        try {
            deviceKeyPromise = withTimeout(
                getDeviceKey(),
                TRUSTED_BROWSER_BOOTSTRAP_TIMEOUT_MS,
                "Trusted browser unlock timed out",
            )
        } catch {
            await Promise.resolve()
            setLockedState()
            return false
        }

        await Promise.resolve()
        setStatus("unlocking")
        setError(null)

        let deviceKey: CryptoKey | null
        try {
            deviceKey = await deviceKeyPromise
        } catch {
            setLockedState()
            return false
        }

        if (!deviceKey) {
            await clearTrustedBrowserState()
            setLockedState()
            return false
        }

        let status: VaultIdentity
        try {
            status = await withTimeout(
                readCurrentVault(),
                TRUSTED_BROWSER_BOOTSTRAP_TIMEOUT_MS,
                "Trusted browser validation timed out",
            )
        } catch (statusError) {
            // Another attempt opened the vault meanwhile; don't lock it again.
            if (getVaultRuntime().key) {
                setStatus("unlocked")
                return true
            }
            // Network failure, timeout, 429 or 5xx says nothing about whether the
            // local trust is still valid. Lock this tab but keep the capsule so the
            // next attempt (or another tab) can still auto-unlock.
            setLockedState()
            // Typing the password would be refused as well.
            if (isVaultRateLimited(statusError)) setError(statusError.message)
            return false
        }

        // Definite mismatch: the server vault moved on (rotation / reset), so the
        // capsule can never unlock again — discard it.
        if (
            !status.hasVault ||
            status.vaultId !== capsule.vaultId ||
            status.vaultGeneration !== capsule.vaultGeneration
        ) {
            await clearTrustedBrowserState()
            setLockedState()
            return false
        }

        let vaultKey: CryptoKey
        try {
            vaultKey = await withTimeout(
                unwrapVaultKey(base64UrlToArrayBuffer(capsule.wrappedVaultKey), deviceKey),
                TRUSTED_BROWSER_BOOTSTRAP_TIMEOUT_MS,
                "Trusted browser unlock timed out",
            )
        } catch (unwrapError) {
            // A capsule that doesn't unwrap under this device key is corrupt;
            // only a timeout is worth retrying later.
            if (!(unwrapError instanceof TimeoutError)) {
                await clearTrustedBrowserState()
            }
            setLockedState()
            return false
        }

        try {
            await finishUnlock(vaultKey, capsule.vaultGeneration, capsule.vaultId)
            return true
        } catch {
            setLockedState()
            return false
        }
    }, [finishUnlock, setLockedState])

    React.useEffect(() => {
        if (statusRef.current !== "unlocked") {
            void attemptTrustedBrowserUnlock()
        }
    }, [attemptTrustedBrowserUnlock])

    React.useEffect(() => {
        const onPageShow = () => {
            if (statusRef.current !== "unlocked") {
                void attemptTrustedBrowserUnlock()
            }
        }

        window.addEventListener("pageshow", onPageShow)

        return () => {
            window.removeEventListener("pageshow", onPageShow)
        }
    }, [attemptTrustedBrowserUnlock])

    // Without a published identity keypair no owner or admin can share a team key
    // with this user. This covers every way to an unlocked vault, including the
    // setup page, which hands over an already unlocked one. Best effort: a
    // failure must not affect the vault itself.
    React.useEffect(() => {
        const runtime = getVaultRuntime()
        if (status !== "unlocked" || !runtime.key || !runtime.vaultGeneration || !runtime.vaultId) return
        void ensureIdentityKeypair(runtime.key, runtime.vaultGeneration, runtime.vaultId).catch(() => {})
    }, [status, vaultGeneration, vaultId])

    // After 2FA redirect, local browser trust auto-unlock (attemptTrustedBrowserUnlock)
    // handles re-opening the vault. If local trust is unavailable, the user
    // enters their password in the unlock prompt. We no longer stash the
    // plaintext password in sessionStorage.

    React.useEffect(() => {
        return subscribeToVaultSync((message: VaultSyncMessage) => {
            if (message.source === tabId) return

            if (message.type === "VAULT_UNLOCKED" && statusRef.current !== "unlocked") {
                void attemptTrustedBrowserUnlock()
                return
            }

            if (message.type === "VAULT_ROTATED") {
                void clearTrustedBrowserState()
                clearVaultRuntime()
                clearOrgVaultKeyCache()
                setVaultGeneration(message.vaultGeneration)
                setVaultId(message.vaultId)
                setStatus("locked")
                setError(null)
                return
            }

            if (message.type === "VAULT_ORG_ROTATED") {
                // Another tab rotated a team key; drop our cached org vault key for
                // that org so the next read fetches the new grant/generation.
                clearOrgVaultKeyCache(message.organizationId)
                return
            }

            if (message.type === "SIGN_OUT") {
                setLockedState()
                // The originating tab has revoked the session server-side; the
                // session cookie in this tab is no longer valid. Hard-navigate
                // to /login so the receiver doesn't sit on an authed-looking page
                // with a locked vault until the next server roundtrip.
                window.location.replace("/login")
                return
            }

            if (message.type === "VAULT_LOCKED") {
                // setLockedState also drops cached org vault keys, which would
                // otherwise outlive the lock in this tab.
                setLockedState()
            }
        })
    }, [attemptTrustedBrowserUnlock, setLockedState, tabId])

    // Auto-lock when the login session expires.
    //
    // The vault previously auto-locked after a fixed idle window. Per product
    // decision it now stays unlocked for the life of the login session and
    // locks only once that session expires (alongside the existing explicit
    // lock / sign-out / rotation paths). Expiry is re-read from the live
    // session on every render, so a server-side session refresh (sliding
    // expiry) pushes the auto-lock time out with it.

    React.useEffect(() => {
        if (status !== "unlocked") return
        if (sessionExpiresAtMs == null) return

        const maybeLock = () => {
            if (statusRef.current !== "unlocked") return
            if (Date.now() >= sessionExpiresAtMs) {
                lockRef.current()
            }
        }

        // The session may already be expired when restoring from a trusted
        // browser, so check immediately as well as on a schedule.
        maybeLock()

        // Fire precisely at expiry; the slow interval is a safety net in case
        // the exact timer is throttled or the tab was suspended past expiry.
        const remaining = Math.min(Math.max(0, sessionExpiresAtMs - Date.now()), MAX_TIMEOUT_MS)
        const expiryTimer = window.setTimeout(maybeLock, remaining)
        const interval = window.setInterval(maybeLock, 60_000)

        return () => {
            window.clearTimeout(expiryTimer)
            window.clearInterval(interval)
        }
    }, [status, sessionExpiresAtMs])

    const unlockWithPassword = React.useCallback(
        async (password: string, options?: UnlockOptions) => {
            setStatus("unlocking")
            setError(null)

            try {
                const materials = await readVaultApiData<{
                    vaultSalt: string
                    passwordWrappedVaultKey: string
                    vaultGeneration: number
                    vaultId: string
                }>("/api/vault/unlock")

                const wrappedVaultKey = base64UrlToArrayBuffer(materials.passwordWrappedVaultKey)
                const passwordKey = await derivePasswordKEK(password, materials.vaultSalt)

                let vaultKey: CryptoKey
                try {
                    vaultKey = await unwrapVaultKey(wrappedVaultKey, passwordKey)
                } catch {
                    throw new Error("Incorrect password")
                }

                await finishUnlock(vaultKey, materials.vaultGeneration, materials.vaultId, options)
            } catch (unlockError) {
                clearVaultRuntime()
                setVaultGeneration(null)
                setVaultId(null)
                setStatus("error")
                // Only surface messages written for this screen: a wrong password, or
                // a rate limit with its waiting time. Any other error (network, API,
                // key-import) gets a generic label so we never leak server-side
                // detail or sensitive metadata.
                const message =
                    isVaultRateLimited(unlockError) ||
                    (unlockError instanceof Error && unlockError.message === "Incorrect password")
                        ? unlockError.message
                        : "Vault unlock failed. Please try again."
                setError(message)
                throw unlockError
            }
        },
        [finishUnlock],
    )

    const lock = React.useCallback(() => {
        setLockedState()
        broadcastVaultMessage({
            type: "VAULT_LOCKED",
            timestamp: Date.now(),
            source: tabId,
        })
    }, [setLockedState, tabId])

    React.useEffect(() => {
        lockRef.current = lock
    }, [lock])

    const wrapDropKey = React.useCallback(async (rawKey: ArrayBuffer) => {
        const vaultKey = getVaultRuntime().key
        if (!vaultKey) {
            throw new Error("Vault is locked")
        }

        return wrapVaultManagedKey(rawKey, vaultKey)
    }, [])

    const unwrapDropKey = React.useCallback(async (wrappedKey: string) => {
        const vaultKey = getVaultRuntime().key
        if (!vaultKey) {
            throw new Error("Vault is locked")
        }

        return unwrapVaultManagedKey(wrappedKey, vaultKey)
    }, [])

    const wrapDropKeyForOrg = React.useCallback(async (rawKey: ArrayBuffer, organizationId: string) => {
        const vaultKey = getVaultRuntime().key
        if (!vaultKey) {
            throw new Error("Vault is locked")
        }
        const handle = await getOrgVaultKey(organizationId, vaultKey)
        if (!handle) {
            const state = await getOrgKeyAccessState(organizationId, vaultKey)
            throw new Error(
                state === "no-identity"
                    ? "Your encryption identity isn't set up yet. Unlock your vault and try again in a moment."
                    : state === "regrant-required"
                      ? ORG_KEY_REGRANT_REQUIRED_MESSAGE
                      : state === "key-unrecoverable"
                        ? ORG_KEY_UNRECOVERABLE_MESSAGE
                        : TEAM_KEY_MISSING_MESSAGE,
            )
        }
        return {
            wrappedKey: await wrapVaultManagedKey(rawKey, handle.key),
            orgKeyGeneration: handle.generation,
            orgKeyOrganizationId: organizationId,
        }
    }, [])

    const unwrapOrgManagedKey = React.useCallback(async (wrappedKey: string, organizationId: string) => {
        const vaultKey = getVaultRuntime().key
        if (!vaultKey) {
            throw new Error("Vault is locked")
        }
        const handle = await getOrgVaultKey(organizationId, vaultKey)
        if (!handle) {
            const state = await getOrgKeyAccessState(organizationId, vaultKey)
            throw new Error(
                state === "regrant-required"
                    ? ORG_KEY_REGRANT_REQUIRED_MESSAGE
                    : state === "key-unrecoverable"
                      ? ORG_KEY_UNRECOVERABLE_MESSAGE
                      : TEAM_KEY_MISSING_MESSAGE,
            )
        }
        return unwrapVaultManagedKey(wrappedKey, handle.key)
    }, [])

    const getOrgVaultKeyHandle = React.useCallback(async (organizationId: string) => {
        const vaultKey = getVaultRuntime().key
        if (!vaultKey) {
            throw new Error("Vault is locked")
        }
        return getOrgVaultKey(organizationId, vaultKey)
    }, [])

    const value = React.useMemo<VaultContextValue>(
        () => ({
            status,
            error,
            vaultGeneration,
            vaultId,
            unlockWithPassword,
            wrapDropKey,
            unwrapDropKey,
            wrapDropKeyForOrg,
            unwrapOrgManagedKey,
            getOrgVaultKeyHandle,
            getVaultKey: () => getVaultRuntime().key,
        }),
        [
            error,
            status,
            unlockWithPassword,
            unwrapDropKey,
            vaultGeneration,
            vaultId,
            wrapDropKey,
            wrapDropKeyForOrg,
            unwrapOrgManagedKey,
            getOrgVaultKeyHandle,
        ],
    )

    return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>
}

export function useVault() {
    const context = React.useContext(VaultContext)
    if (!context) {
        throw new Error("useVault must be used within a VaultProvider")
    }
    return context
}

export function useOptionalVault() {
    return React.useContext(VaultContext)
}
