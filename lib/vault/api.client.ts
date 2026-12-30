import "client-only"

import posthog from "posthog-js"
import { toast } from "sonner"

import { authClient } from "@/lib/auth/client"
import { publicEnv } from "@/lib/public-env"
import { arrayBufferToBase64Url, generateDeviceWrappingKey, wrapVaultKey } from "@/lib/vault/crypto"
import { broadcastVaultMessage } from "@/lib/vault/sync"
import {
    clearTrustedBrowserState,
    getDeviceKey,
    readCapsule,
    storeCapsule,
    storeDeviceKey,
} from "@/lib/vault/trusted-browser"

const LOCAL_TRUST_TTL_MS = 30 * 24 * 60 * 60 * 1000

export class VaultApiError extends Error {
    readonly code: string

    constructor(message: string, code: string) {
        super(message)
        this.name = "VaultApiError"
        this.code = code
    }
}

/** The server refused for now because of a rate limit; the error's message says how long to wait. */
export function isVaultRateLimited(error: unknown): error is VaultApiError {
    return error instanceof VaultApiError && error.code === "RATE_LIMITED"
}

function describeVaultApiError(status: number, payload: unknown): { message: string; code: string } {
    const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null
    const error = record?.error

    // Standard API error: { error: { message, code } }
    if (error && typeof error === "object") {
        const errorRecord = error as Record<string, unknown>
        if (typeof errorRecord.message === "string") {
            return {
                message: errorRecord.message,
                code: typeof errorRecord.code === "string" ? errorRecord.code : "UNKNOWN",
            }
        }
    }

    // Rate limiter (lib/infra/rate-limit.ts): { error: "Too many requests", message, retryAfter }.
    // The code mirrors ErrorCodes.RATE_LIMITED.
    if (status === 429) {
        const retryAfter = typeof record?.retryAfter === "number" ? record.retryAfter : null
        const minutes = retryAfter && retryAfter > 0 ? Math.ceil(retryAfter / 60) : null
        return {
            message: minutes
                ? `Too many attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`
                : "Too many attempts. Please try again later.",
            code: "RATE_LIMITED",
        }
    }

    if (typeof record?.message === "string") {
        return { message: record.message, code: "UNKNOWN" }
    }

    return {
        message: status >= 500 ? "Something went wrong on our side. Please try again." : `Request failed (${status})`,
        code: "UNKNOWN",
    }
}

export async function readVaultApiData<T>(
    input: string,
    init?: RequestInit,
    parse?: (value: unknown) => T,
): Promise<T> {
    const headers = new Headers(init?.headers)
    if (init?.body && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json")
    }

    const response = await fetch(input, {
        ...init,
        credentials: "include",
        headers,
    })

    const payload: unknown = await response.json().catch(() => null)

    if (!response.ok) {
        const { message, code } = describeVaultApiError(response.status, payload)
        throw new VaultApiError(message, code)
    }

    if (!payload || typeof payload !== "object" || !("data" in payload)) {
        throw new VaultApiError("Vault API returned an invalid response", "INVALID_RESPONSE")
    }
    const data = (payload as { data?: unknown }).data
    return parse ? parse(data) : (data as T)
}

export async function persistTrustedBrowser(vaultKey: CryptoKey, vaultGeneration: number, vaultId: string) {
    const existingCapsule = readCapsule()
    const deviceId = existingCapsule?.deviceId ?? crypto.randomUUID()
    let deviceKey = await getDeviceKey()

    if (!deviceKey) {
        deviceKey = await generateDeviceWrappingKey()
        await storeDeviceKey(deviceKey)
    }

    const wrappedVaultKey = arrayBufferToBase64Url(await wrapVaultKey(vaultKey, deviceKey))

    storeCapsule({
        version: 2,
        deviceId,
        vaultId,
        vaultGeneration,
        wrappedVaultKey,
        expiresAt: Date.now() + LOCAL_TRUST_TTL_MS,
    })
}

/**
 * Forget this browser's vault trust (capsule + device key) and tell other tabs
 * to lock and leave. For flows where the server session is already gone (e.g.
 * account deletion) and `authClient.signOut` would have nothing to revoke.
 */
export function clearVaultForSignOut(source: string): Promise<void> {
    const cleared = clearTrustedBrowserState().catch(() => {
        // Best effort cleanup before sign-out.
    })

    try {
        broadcastVaultMessage({
            type: "SIGN_OUT",
            timestamp: Date.now(),
            source,
        })
    } catch {
        // Cross-tab sync unavailable; other tabs lock on their next request.
    }

    // Sign-out navigates with a full page load, so PostHogIdentify never sees
    // the userId → null transition. Reset here so the next person on this
    // browser is not attributed to the previous user's identified profile.
    if (publicEnv.NEXT_PUBLIC_POSTHOG_KEY) {
        try {
            posthog.reset()
        } catch {
            // Analytics must never block sign-out.
        }
    }
    return cleared
}

/** Sign out and leave for `redirectTo`. Never rejects: if the session couldn't be ended, it says so. */
export async function signOutWithVaultCleanup(source: string, redirectTo = "/"): Promise<void> {
    void clearVaultForSignOut(source)
    try {
        const { error } = await authClient.signOut()
        if (!error) {
            window.location.replace(redirectTo)
            return
        }
    } catch {
        // No answer from the server.
    }
    toast.error("Couldn't sign you out. You're still signed in; check your connection and try again.")
}
