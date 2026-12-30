/** The `type/subtype` shape the server accepts, without parameters. */
export const MIME_TYPE_PATTERN = /^[\w\-]+\/[\w\-+.]+$/

/** Types the server never records for a file, because a browser would run them as script. */
export const BLOCKED_MIME_TYPE_PATTERN =
    /^(text\/html|application\/javascript|application\/x-javascript|text\/javascript|application\/xhtml\+xml)$/i

/**
 * The MIME type to declare for an upload. The stored bytes are ciphertext, so
 * a type the server refuses (an .html or .js file) or cannot parse is sent as a
 * generic binary instead of failing the whole upload. The encrypted file name
 * keeps the extension.
 */
export function safeUploadMimeType(file: { type: string }): string {
    return MIME_TYPE_PATTERN.test(file.type) && !BLOCKED_MIME_TYPE_PATTERN.test(file.type)
        ? file.type
        : "application/octet-stream"
}
