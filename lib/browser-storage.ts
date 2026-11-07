/**
 * localStorage access that never throws. Storage can be unavailable (private
 * windows, blocked site data, sandboxed iframes, SSR) — callers treat a failed
 * read as "nothing stored" and a failed write as "not persisted".
 */

export function readLocalStorage(key: string): string | null {
    try {
        return typeof window === "undefined" ? null : window.localStorage.getItem(key)
    } catch {
        return null
    }
}

export function writeLocalStorage(key: string, value: string): void {
    try {
        window.localStorage.setItem(key, value)
    } catch {
        // Storage blocked: the change lasts for this page view only.
    }
}
