/**
 * Normalize what someone typed as a domain ("https://Example.com/path") to a
 * bare lowercase host name ("example.com").
 */
export function sanitizeDomain(domain: string): string {
    let sanitized = domain.toLowerCase().trim()
    sanitized = sanitized.replace(/^https?:\/\//, "")
    sanitized = sanitized.split("/")[0] || ""
    sanitized = sanitized.split(":")[0] || ""
    sanitized = sanitized.replace(/[^a-z0-9.-]/g, "")
    sanitized = sanitized.replace(/^[.-]+|[.-]+$/g, "")

    return sanitized
}
