// Regenerated daily, so the mandatory expiry date below always lies ahead.
export const revalidate = 86400

const EXPIRES_AFTER_MS = 180 * 24 * 60 * 60 * 1000

/** RFC 9116 contact file for security researchers; SECURITY.md holds the full policy. */
export function GET() {
    const lines = [
        "Contact: mailto:security@anon.li",
        `Expires: ${new Date(Date.now() + EXPIRES_AFTER_MS).toISOString()}`,
        "Preferred-Languages: en",
        "Canonical: https://anon.li/.well-known/security.txt",
        "Policy: https://anon.li/docs/security#responsible-disclosure",
    ]
    return new Response(`${lines.join("\n")}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}
