/**
 * Centralized logging with sensitive-data sanitization.
 *
 * - Every message, data payload, and error is sanitized before it is written.
 * - Production writes one JSON object per line (log-drain friendly); other
 *   environments write a human-readable multi-line format.
 * - `LOG_LEVEL` (debug | info | warn | error | silent) sets the minimum level.
 *   Defaults: debug in development, info elsewhere; the test setup silences it.
 *
 * Inside a route handler run by withPolicy, vaultRoute or cronRoute, every
 * entry carries the request's id (see lib/api/request-id.ts).
 *
 * Attaching errors: `logger.error(message, error, data)` takes the error
 * positionally. At every level an `error` key inside `data` is lifted into the
 * entry's error field, so `logger.warn("…", { dropId, error })` records the
 * error's message and code instead of serializing an Error as `{}`.
 */

// Supplies the current request's id on the server (lib/infra/request-context.ts
// registers itself). The logger also ships in client bundles, so it must not
// import Node's async context itself.
let requestIdSource: () => string | undefined = () => undefined

export function setRequestIdSource(source: () => string | undefined): void {
    requestIdSource = source
}

// Patterns that indicate sensitive data
const SENSITIVE_PATTERNS = [
    /password/i,
    /secret/i,
    /token/i,
    /api[_-]?key/i,
    /auth/i,
    /bearer/i,
    /credential/i,
    /private[_-]?key/i,
    /session/i,
    /cookie/i,
]

// Keys that should be redacted in objects
const SENSITIVE_KEYS = new Set([
    "password",
    "secret",
    "token",
    "apikey",
    "api_key",
    "authorization",
    "cookie",
    "session",
    "sessiontoken",
    "accesstoken",
    "access_token",
    "refreshtoken",
    "refresh_token",
    "privatekey",
    "private_key",
    "encryptionkey",
    "encryption_key",
    "salt",
    "iv",
    "totp",
    "totpsecret",
    "backupcodes",
    "stripecustomerid",
    "stripesubscriptionid",
])

// Record ids look just like opaque tokens (a cuid has 25 characters), but
// without them a logged failure cannot be traced to an account or a team.
const TRACEABLE_ID_KEYS = new Set([
    "userId",
    "targetUserId",
    "actorId",
    "organizationId",
    "team_id",
    "dropId",
    "formId",
    "form_id",
    "aliasId",
    "recipientId",
    "domainId",
    "fileId",
    "subscriptionId",
    "mcp_client",
])
const TRACEABLE_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/

/**
 * Redact query parameters from URLs (may contain tokens, keys, etc.)
 */
function sanitizeUrl(str: string): string {
    return str.replace(/(\?|&)([^=&]+)=([^&\s]+)/g, (_, sep, key) => {
        return `${sep}${key}=[REDACTED]`
    })
}

/**
 * Redact credentials embedded in URI authority sections.
 *
 * Connection strings are commonly included in database/client error messages,
 * and neither the username nor password should leave the process in telemetry.
 */
function sanitizeUriCredentials(str: string): string {
    return str.replace(/\b([a-z][a-z0-9+.-]*:\/\/)([^:\s/@]+):([^@\s/]+)@/gi, "$1[REDACTED]:[REDACTED]@")
}

/**
 * Sanitize a string value by redacting tokens, email addresses, and URL params
 */
export function sanitizeString(str: string): string {
    let sanitized = str
        // Authentication headers are often interpolated into exception messages.
        .replace(/\b(bearer|basic)\s+\S+/gi, "$1 [REDACTED]")
        // Upstash errors quote the failed command, and rate-limit keys hold IP addresses.
        .replace(/, command was: .*/s, ", command was: [REDACTED]")
        // DNS errors name the domain that was looked up, which is a customer's.
        .replace(/\b(query[A-Z]\w* E[A-Z]+) \S+/g, "$1 [REDACTED]")

    sanitized = sanitizeUriCredentials(sanitized)

    // Redact common secret assignments even when they are not URL parameters.
    sanitized = sanitized.replace(
        /\b(password|secret|token|api[_-]?key|authorization|credential|private[_-]?key|session(?:token)?|access[_-]?token|refresh[_-]?token)(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi,
        "$1$2[REDACTED]",
    )

    // Redact query parameters in URLs and URL-like strings.
    sanitized = sanitizeUrl(sanitized)

    // Redact email addresses wherever they appear in a larger message.
    sanitized = sanitized.replace(/\b([a-z0-9._%+-])[a-z0-9._%+-]*@([a-z0-9.-]+\.[a-z]{2,})\b/gi, "$1***@$2")

    // Redact long base64/hex-like tokens
    if (sanitized.length > 20 && /^[A-Za-z0-9+/=_-]+$/.test(sanitized)) {
        return "[REDACTED]"
    }

    return sanitized
}

export function sanitizeObject(obj: unknown, depth = 0): unknown {
    // Prevent infinite recursion
    if (depth > 10) return "[MAX_DEPTH]"

    if (obj === null || obj === undefined) {
        return obj
    }

    if (typeof obj === "string") {
        return sanitizeString(obj)
    }

    if (typeof obj === "number" || typeof obj === "boolean") {
        return obj
    }

    // Error fields (message, stack) are non-enumerable and would serialize as {}.
    if (obj instanceof Error) {
        return sanitizeError(obj)
    }

    if (Array.isArray(obj)) {
        return obj.map((item) => sanitizeObject(item, depth + 1))
    }

    if (typeof obj === "object") {
        const sanitized: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(obj)) {
            const lowerKey = key.toLowerCase()

            if (SENSITIVE_KEYS.has(lowerKey) || SENSITIVE_PATTERNS.some((p) => p.test(key))) {
                sanitized[key] = "[REDACTED]"
            } else if (TRACEABLE_ID_KEYS.has(key) && typeof value === "string" && TRACEABLE_ID_PATTERN.test(value)) {
                sanitized[key] = value
            } else {
                sanitized[key] = sanitizeObject(value, depth + 1)
            }
        }
        return sanitized
    }

    return String(obj)
}

/**
 * Sanitize a stack trace by redacting sensitive data in each line.
 */
function sanitizeStack(stack: string): string {
    return stack
        .split("\n")
        .map((line) => sanitizeString(line))
        .join("\n")
}

/**
 * Extract a safe error message without sensitive data.
 * Sanitizes error messages (which may contain Prisma/Stripe data)
 * and stack traces (which may contain URLs with tokens).
 */
export function sanitizeError(
    error: unknown,
    includeStack = process.env.NODE_ENV === "development",
): { message: string; stack?: string; code?: string } {
    if (error instanceof Error) {
        // Sanitize the full message — external libs (Prisma, Stripe) may include
        // sensitive data like connection strings, query params, or partial tokens
        let message = error.message
        if (message.includes("?") && message.includes("=")) {
            message = sanitizeUrl(message)
        }
        message = sanitizeString(message)

        return {
            message,
            stack: includeStack && error.stack ? sanitizeStack(error.stack) : undefined,
            code:
                typeof (error as Error & { code?: unknown }).code === "string"
                    ? sanitizeString((error as Error & { code: string }).code)
                    : undefined,
        }
    }

    if (typeof error === "string") {
        return { message: sanitizeString(error) }
    }

    return { message: "Unknown error occurred" }
}

type LogLevel = "debug" | "info" | "warn" | "error"

const LEVEL_RANK: Record<LogLevel | "silent", number> = {
    debug: 10,
    info: 20,
    warn: 30,
    error: 40,
    silent: Number.POSITIVE_INFINITY,
}

function isEnabled(level: LogLevel): boolean {
    const configured = process.env.LOG_LEVEL?.toLowerCase()
    const minimum =
        configured && configured in LEVEL_RANK
            ? LEVEL_RANK[configured as keyof typeof LEVEL_RANK]
            : process.env.NODE_ENV === "development"
              ? LEVEL_RANK.debug
              : LEVEL_RANK.info
    return LEVEL_RANK[level] >= minimum
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== "object") return false
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

/**
 * Normalize the (error, data) pair: lift `data.error` into the error slot and
 * accept a context object mistakenly passed as `error` (`logger.error(msg, { … })`).
 */
function splitErrorAndData(error: unknown, data: unknown): { error: unknown; data: unknown } {
    if (data === undefined && isPlainObject(error)) {
        data = error
        error = undefined
    }
    if (error === undefined && isPlainObject(data) && "error" in data) {
        const lifted = data.error
        if (lifted instanceof Error || typeof lifted === "string") {
            const rest: Record<string, unknown> = { ...data }
            delete rest.error
            return { error: lifted, data: Object.keys(rest).length > 0 ? rest : undefined }
        }
    }
    return { error, data }
}

interface LogEntry {
    level: LogLevel
    context: string
    message: string
    timestamp: string
    data?: unknown
    error?: { message: string; stack?: string; code?: string }
    requestId?: string
}

/**
 * Create a structured log entry
 */
function createLogEntry(level: LogLevel, context: string, message: string, data?: unknown, error?: unknown): LogEntry {
    const entry: LogEntry = {
        level,
        context: sanitizeString(context),
        message: sanitizeString(message),
        timestamp: new Date().toISOString(),
    }

    const requestId = requestIdSource()
    if (requestId) entry.requestId = requestId

    const normalized = splitErrorAndData(error, data)

    if (normalized.data !== undefined) {
        entry.data = sanitizeObject(normalized.data)
    }

    if (normalized.error !== undefined) {
        entry.error = sanitizeError(normalized.error)
    }

    return entry
}

/**
 * Format log entry for console output
 */
function formatForConsole(entry: LogEntry): string {
    const prefix = `[${entry.timestamp}] [${entry.level.toUpperCase()}] [${entry.context}]${entry.requestId ? ` [${entry.requestId}]` : ""}`
    let output = `${prefix} ${entry.message}`

    if (entry.data) {
        output += `\n  Data: ${JSON.stringify(entry.data)}`
    }

    if (entry.error) {
        output += `\n  Error: ${entry.error.message}`
        if (entry.error.code) {
            output += ` (code: ${entry.error.code})`
        }
        if (entry.error.stack) {
            output += `\n  Stack: ${entry.error.stack}`
        }
    }

    return output
}

/**
 * Write an entry: JSON lines in production, readable text elsewhere.
 */
function log(entry: LogEntry): void {
    const formatted = process.env.NODE_ENV === "production" ? JSON.stringify(entry) : formatForConsole(entry)

    switch (entry.level) {
        case "debug":
            console.debug(formatted)
            break
        case "info":
            console.info(formatted)
            break
        case "warn":
            console.warn(formatted)
            break
        case "error":
            console.error(formatted)
            break
    }
}

function logAt(level: Exclude<LogLevel, "error">, context: string, message: string, data?: unknown): void {
    if (!isEnabled(level)) return
    log(createLogEntry(level, context, message, data))
}

/**
 * Optional sink for error logs (e.g. PostHog). Registered at startup by
 * lib/analytics/posthog.server.ts so the logger carries no static import of the telemetry
 * SDK and no telemetry is wired in environments that don't configure it.
 */
type ErrorSink = (context: string, message: string, error?: unknown, data?: unknown) => void
// Kept on globalThis because Next.js can load this module once for
// instrumentation, which registers the sink, and again for pages and actions.
const shared = globalThis as typeof globalThis & { anonliErrorSink?: ErrorSink | null }
export function setErrorSink(sink: ErrorSink | null): void {
    shared.anonliErrorSink = sink
}

/**
 * Log an error with sanitized data. The error sink (telemetry) receives the
 * error even when console output is silenced by LOG_LEVEL.
 *
 * @example
 * logError("DropService", "Failed to create drop", error, { userId: "123" })
 */
export function logError(context: string, message: string, error?: unknown, data?: unknown): void {
    const normalized = splitErrorAndData(error, data)
    if (isEnabled("error")) {
        log(createLogEntry("error", context, message, normalized.data, normalized.error))
    }
    if (shared.anonliErrorSink) {
        try {
            shared.anonliErrorSink(context, message, normalized.error, normalized.data)
        } catch {
            // Never let telemetry failures break logging.
        }
    }
}

/**
 * Create a logger scoped to a specific context
 *
 * @example
 * const logger = createLogger("DropService")
 * logger.info("Drop created", { dropId: "abc123" })
 * logger.error("Failed to create drop", error)
 */
export function createLogger(context: string) {
    return {
        debug: (message: string, data?: unknown) => logAt("debug", context, message, data),
        info: (message: string, data?: unknown) => logAt("info", context, message, data),
        warn: (message: string, data?: unknown) => logAt("warn", context, message, data),
        error: (message: string, error?: unknown, data?: unknown) => logError(context, message, error, data),
    }
}
