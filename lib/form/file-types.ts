/**
 * File rules shared by the public form page and the server, so the browser
 * never accepts a file the server then refuses.
 */

export function isFile(value: unknown): value is File {
    return typeof File !== "undefined" && value instanceof File
}

/** Whether a MIME type matches a field's accepted list ("image/*" or exact). An empty list accepts everything. */
export function mimeAllowed(mimeType: string, accepted?: string[]): boolean {
    if (!accepted || accepted.length === 0) return true
    const mime = mimeType.toLowerCase()
    return accepted.some((pattern) => {
        const normalized = pattern.trim().toLowerCase()
        if (!normalized) return false
        if (normalized.endsWith("/*")) return mime.startsWith(normalized.slice(0, -1))
        return mime === normalized
    })
}
