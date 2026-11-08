/**
 * Typed API Error class for consistent error handling across API routes
 * Use these instead of throwing plain Error() for predictable status codes
 */
export class ApiError extends Error {
    constructor(
        message: string,
        public statusCode: number = 500,
        public code?: string,
    ) {
        super(message)
        this.name = "ApiError"
    }
}

/** One invalid request field: its dotted path and what is wrong with it. */
export interface FieldIssue {
    field: string
    message: string
}

// Convenience error classes for common scenarios
export class ValidationError extends ApiError {
    /** Per-field problems, when the error is about specific request fields. */
    public details?: FieldIssue[]

    constructor(message: string, code?: string) {
        super(message, 400, code || "VALIDATION_ERROR")
        this.name = "ValidationError"
    }

    /** The standard "Validation failed" error for one request field. */
    static field(field: string, message: string): ValidationError {
        const error = new ValidationError("Validation failed")
        error.details = [{ field, message }]
        return error
    }
}

export class UnauthorizedError extends ApiError {
    constructor(message: string = "Unauthorized", code?: string) {
        super(message, 401, code || "UNAUTHORIZED")
        this.name = "UnauthorizedError"
    }
}

export class ForbiddenError extends ApiError {
    constructor(message: string, code?: string) {
        super(message, 403, code || "FORBIDDEN")
        this.name = "ForbiddenError"
    }
}

export class NotFoundError extends ApiError {
    constructor(message: string = "Not found", code?: string) {
        super(message, 404, code || "NOT_FOUND")
        this.name = "NotFoundError"
    }
}

export class ConflictError extends ApiError {
    constructor(message: string, code?: string) {
        super(message, 409, code || "CONFLICT")
        this.name = "ConflictError"
    }
}

/** The resource existed but was removed for good (e.g. taken down for abuse). */
export class GoneError extends ApiError {
    constructor(message: string, code?: string) {
        super(message, 410, code || "GONE")
        this.name = "GoneError"
    }
}

export class RateLimitError extends ApiError {
    constructor(message: string = "Too many requests", code?: string) {
        super(message, 429, code || "RATE_LIMITED")
        this.name = "RateLimitError"
    }
}

type UpgradeScope =
    | "alias_random"
    | "alias_custom"
    | "alias_domains"
    | "alias_recipients"
    | "alias_recipients_per_alias"
    | "drop_file_size"
    | "drop_bandwidth"
    | "drop_expiry"
    | "drop_custom_key"
    | "form_forms"
    | "form_branding"
    | "form_custom_key"
    | "form_file_uploads"
    | "form_submissions"

export interface UpgradeRequiredDetails {
    scope: UpgradeScope
    currentTier: "guest" | "free" | "plus" | "pro"
    suggestedTier: "plus" | "pro"
    currentValue?: number | string
    limitValue?: number | string
}

/** The plan to suggest when `currentTier` hits a limit: the next tier up, and Pro for Pro. */
export function suggestedTierFor(currentTier: UpgradeRequiredDetails["currentTier"]): "plus" | "pro" {
    return currentTier === "plus" || currentTier === "pro" ? "pro" : "plus"
}

export class UpgradeRequiredError extends ApiError {
    public readonly details: UpgradeRequiredDetails

    constructor(message: string, details: UpgradeRequiredDetails) {
        super(message, 402, "UPGRADE_REQUIRED")
        this.name = "UpgradeRequiredError"
        this.details = details
    }
}

export class ServiceUnavailableError extends ApiError {
    constructor(message: string = "Service unavailable", code?: string) {
        super(message, 503, code || "SERVICE_UNAVAILABLE")
        this.name = "ServiceUnavailableError"
    }
}
