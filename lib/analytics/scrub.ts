/**
 * PostHog event redaction — the zero-knowledge guardrail. Runs in posthog-js
 * `before_send` (client) and is reused for server-event properties. Kept free of
 * any posthog import so it can be unit-tested in isolation.
 *
 * Guarantees:
 *  - Events from secret-bearing / internal routes are dropped entirely: Drop
 *    download `/d/*` (the decryption key is in the URL fragment), public Form
 *    routes (`/f/*` and `/embed/f/*`), auth/verify token routes (`/reset`,
 *    `/verify-recipient`, `/email-change`, `/2fa`), and `/admin`.
 *  - Every other event is scrubbed at any depth, person properties (`$set`,
 *    `$set_once`) included. posthog-js remembers the page a session or person
 *    started on and repeats it on later events (`$session_entry_url`,
 *    `$initial_current_url`, …), so a Drop link opened earlier in the session
 *    would otherwise leave with an ordinary pageview.
 *  - URL properties never retain a `#fragment`; query strings are filtered to an
 *    attribution allowlist; resource IDs in paths are masked to `[id]`.
 *  - Links to private routes inside any other string (element chains, exception
 *    messages, stack frames) are redacted, key and all.
 *  - Known third-party noise `$exception` events (browser extensions / antivirus
 *    / email link-scanners) are dropped — they carry no app frames and are pure
 *    false positives in error tracking.
 */

export interface PostHogEventLike {
    event?: string
    properties?: Record<string, unknown>
    $set?: Record<string, unknown>
    $set_once?: Record<string, unknown>
}

// Unhandled rejections injected by software *outside* the page — Microsoft
// Outlook/Office "SafeLink" link-scanners, antivirus, and browser extensions.
// They surface as synthetic rejections with no app stack frames and are a
// well-known error-tracking false positive, so we never want to capture them.
const NOISE_EXCEPTION_PATTERNS = [
    // "Object Not Found Matching Id:N, MethodName:update, ParamCount:4" — the
    // canonical Outlook SafeLink / antivirus injected-script rejection.
    /Object Not Found Matching Id:\d+, MethodName:/i,
]

// Pages whose URL can carry a secret (Drop key fragment, auth/verify token).
const SECRET_URL_PATH_PREFIXES = ["/d", "/f", "/embed/f", "/verify-recipient", "/email-change", "/reset"]

// Those, plus internal-only pages — never emit ANY event from these.
const PRIVATE_PATH_PREFIXES = [...SECRET_URL_PATH_PREFIXES, "/2fa", "/admin"]

// Query params worth keeping for attribution; everything else is stripped so a
// stray token/secret in the query string never reaches PostHog.
const QUERY_ALLOWLIST = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "ref",
    "highlight",
    "gclid",
    "fbclid",
])

// Matched on the key, not on what the value looks like: rewriting every URL
// would also rewrite stack-frame filenames and break error symbolication.
const URL_KEY_PATTERN = /(?:url|referrer|pathname|href)$/i

// A link to a Drop or Form, with its query and key fragment, inside free text.
const PRIVATE_LINK_PATTERN = /\/(?:d|f|embed\/f)\/[A-Za-z0-9_-]+(?:[?#][^\s"'<>()\\]*)?/g
const TOKEN_PARAM_PATTERN = /([?&]token=)[^&#\s"'<>()\\]+/gi

function beforeChar(s: string, ch: string): string {
    const i = s.indexOf(ch)
    return i === -1 ? s : s.slice(0, i)
}

function matchesPrefix(pathname: string, prefixes: readonly string[]): boolean {
    return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

function matchesPrivatePrefix(pathname: string): boolean {
    return matchesPrefix(pathname, PRIVATE_PATH_PREFIXES)
}

/**
 * True when the page's own URL can hold a secret. PostHog must not even start
 * there: it stores the landing URL and sends it with requests that never pass
 * through `before_send`.
 */
export function isSecretUrlPath(pathname: string): boolean {
    return matchesPrefix(pathname, SECRET_URL_PATH_PREFIXES)
}

// Path segments that are always immediately followed by a resource id. Masking
// positionally is independent of id length and charset, so it survives an id
// format change (e.g. Drop/Form ids shortening to 8 chars, which falls under
// looksLikeId's >=12 floor) and also covers an id that happens to be all-letters
// or all-digits and would evade the heuristic below.
//
// Deliberately errs toward masking: a static sub-route sitting under one of these
// (only `/api/v1/form/submission/*`, which is never a page view) also becomes
// `[id]`. Losing that label costs nothing; under-masking would leak a form id.
const ID_BEARING_PARENTS = new Set(["form", "forms", "drop", "drops", "submission"])

// Heuristic fallback: random-looking IDs (uuid, or >=12-char base62-ish with a
// digit) are masked; human-readable slugs (blog/docs, all letters/hyphens, no
// digits) survive.
function looksLikeId(segment: string): boolean {
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return true
    return segment.length >= 12 && /^[A-Za-z0-9_-]+$/.test(segment) && /[0-9]/.test(segment) && /[A-Za-z]/.test(segment)
}

function maskIds(pathname: string): string {
    const parts = pathname.split("/")
    return parts
        .map((seg, i) => {
            const parent = parts[i - 1]
            if (seg && parent && ID_BEARING_PARENTS.has(parent)) return "[id]"
            return looksLikeId(seg) ? "[id]" : seg
        })
        .join("/")
}

function sanitizeUrl(raw: string): string {
    try {
        const u = new URL(raw)
        u.hash = ""
        if (matchesPrivatePrefix(u.pathname)) {
            u.pathname = "/[private]"
            u.search = ""
            return u.toString()
        }
        const kept = new URLSearchParams()
        u.searchParams.forEach((v, k) => {
            if (QUERY_ALLOWLIST.has(k.toLowerCase())) kept.set(k, v)
        })
        u.search = kept.toString()
        u.pathname = maskIds(u.pathname)
        return u.toString()
    } catch {
        // Not a full URL (bare path / referrer) — strip fragment + query manually.
        const pathname = beforeChar(beforeChar(raw, "#"), "?")
        return matchesPrivatePrefix(pathname) ? "/[private]" : maskIds(pathname)
    }
}

// True when an `$exception` event matches a known third-party noise signature.
// Checks both the normalized `$exception_list[].value` and the flat
// `$exception_values` array so it works regardless of payload shape.
function isNoiseException(props: Record<string, unknown>): boolean {
    const messages: string[] = []

    const list = props.$exception_list
    if (Array.isArray(list)) {
        for (const ex of list) {
            const value = ex && typeof ex === "object" ? (ex as Record<string, unknown>).value : null
            if (typeof value === "string") messages.push(value)
        }
    }

    const values = props.$exception_values
    if (Array.isArray(values)) {
        for (const value of values) if (typeof value === "string") messages.push(value)
    }

    return messages.some((message) => NOISE_EXCEPTION_PATTERNS.some((pattern) => pattern.test(message)))
}

function pathFromProps(props: Record<string, unknown>): string {
    const pathname = props.$pathname
    if (typeof pathname === "string") return pathname
    const url = props.$current_url
    if (typeof url === "string") {
        try {
            return new URL(url).pathname
        } catch {
            return ""
        }
    }
    return ""
}

function scrubText(value: string): string {
    return value.replace(PRIVATE_LINK_PATTERN, "/[private]").replace(TOKEN_PARAM_PATTERN, "$1[redacted]")
}

function scrubValue(key: string, value: unknown): unknown {
    if (typeof value === "string") {
        if (key === "$elements_chain") return scrubText(value).replace(/#[^"'\s)]+/g, "#[redacted]")
        return URL_KEY_PATTERN.test(key) ? sanitizeUrl(value) : scrubText(value)
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => {
            value[index] = scrubValue(key, item)
        })
    } else if (value && typeof value === "object") {
        scrubRecord(value as Record<string, unknown>)
    }
    return value
}

function scrubRecord(record: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(record)) {
        const scrubbed = scrubValue(key, value)
        // Heatmap data is keyed by page URL.
        const safeKey = /^https?:\/\//i.test(key) ? sanitizeUrl(key) : key
        if (safeKey !== key) delete record[key]
        record[safeKey] = scrubbed
    }
}

/**
 * Redact a PostHog event in place. Returns the event, or `null` to drop it.
 */
export function scrubPostHogEvent(event: PostHogEventLike | null): PostHogEventLike | null {
    if (!event || !event.properties) return event
    const props = event.properties

    // Drop known third-party noise rejections before anything else.
    if (event.event === "$exception" && isNoiseException(props)) return null

    const pathname = pathFromProps(props)
    if (pathname && matchesPrivatePrefix(pathname)) return null

    scrubRecord(props)
    if (event.$set) scrubRecord(event.$set)
    if (event.$set_once) scrubRecord(event.$set_once)

    return event
}
