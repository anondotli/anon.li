import "server-only"

/**
 * The v1 API response envelope (documented in content/docs/api/index.mdx):
 *
 * - Success: { data: T, meta: { request_id } }
 * - List:    { data: T[], meta: { request_id, total, limit, offset, has_more, ... } }
 * - Error:   { error: { message, code, details? }, meta: { request_id } }
 *
 * The internal first-party routes (/api/vault/*) share it.
 */

import { NextResponse } from "next/server"
import { ZodError } from "zod"

import {
    ApiError,
    UpgradeRequiredError,
    ValidationError,
    type FieldIssue,
    type UpgradeRequiredDetails,
} from "@/lib/errors"
import { createLogger } from "@/lib/logger"

const logger = createLogger("APIResponse")
const NO_STORE_HEADER_VALUE = "no-store, max-age=0"

interface ResponseMeta {
    request_id: string
}

interface PaginationMeta extends ResponseMeta {
    total: number
    limit: number
    offset: number
    has_more: boolean
}

interface ApiSuccessResponse<T> {
    data: T
    meta: ResponseMeta
}

interface ApiListResponse<T> {
    data: T[]
    meta: PaginationMeta
}

/** Upgrade guidance on a 402, in wire (snake_case) form. */
interface WireUpgradeDetails {
    scope: UpgradeRequiredDetails["scope"]
    current_tier: UpgradeRequiredDetails["currentTier"]
    suggested_tier: UpgradeRequiredDetails["suggestedTier"]
    current_value?: number | string
    limit_value?: number | string
}

type ApiErrorDetails = FieldIssue[] | { upgrade: WireUpgradeDetails }

interface ApiErrorResponse {
    error: {
        message: string
        code: string
        details?: ApiErrorDetails
    }
    meta: ResponseMeta
}

export function apiSuccess<T>(data: T, requestId: string): NextResponse<ApiSuccessResponse<T>> {
    return NextResponse.json({ data, meta: { request_id: requestId } })
}

/** 201 for a request that created a resource. */
export function apiCreated<T>(data: T, requestId: string): NextResponse<ApiSuccessResponse<T>> {
    return NextResponse.json({ data, meta: { request_id: requestId } }, { status: 201 })
}

/** The body every DELETE that removed a resource answers with. */
export function apiDeleted(
    id: string,
    requestId: string,
): NextResponse<ApiSuccessResponse<{ id: string; deleted: true }>> {
    return apiSuccess({ id, deleted: true as const }, requestId)
}

/** A page of a paginated collection. */
export function apiList<T>(
    data: T[],
    requestId: string,
    pagination: { total: number; limit: number; offset: number },
    additionalMeta?: Record<string, unknown>,
): NextResponse<ApiListResponse<T>> {
    return NextResponse.json({
        data,
        meta: {
            request_id: requestId,
            total: pagination.total,
            limit: pagination.limit,
            offset: pagination.offset,
            has_more: pagination.offset + data.length < pagination.total,
            ...additionalMeta,
        },
    })
}

/** A small, bounded collection returned whole, in the same shape as a page. */
export function apiFullList<T>(data: T[], requestId: string): NextResponse<ApiListResponse<T>> {
    return apiList(data, requestId, { total: data.length, limit: data.length, offset: 0 })
}

export const ErrorCodes = {
    // 4xx Client Errors
    VALIDATION_ERROR: "VALIDATION_ERROR",
    INVALID_REQUEST: "INVALID_REQUEST",
    UNAUTHORIZED: "UNAUTHORIZED",
    // 401: signed in, but the session is too old for a sensitive operation
    // (vault setup / password change) — the client should prompt a re-sign-in.
    SESSION_NOT_FRESH: "SESSION_NOT_FRESH",
    // 402: the plan (or the team's subscription) doesn't cover this request.
    UPGRADE_REQUIRED: "UPGRADE_REQUIRED",
    FORBIDDEN: "FORBIDDEN",
    NOT_FOUND: "NOT_FOUND",
    CONFLICT: "CONFLICT",
    // 409 variants the vault client branches on (mirrored in lib/vault/error-codes.ts):
    // rotation data changed since it was prepared (retry the rotation)…
    ROTATION_DATA_CHANGED: "ROTATION_DATA_CHANGED",
    // …a write used a stale org vault key generation (refresh key, retry)…
    ORG_KEY_GENERATION_MISMATCH: "ORG_KEY_GENERATION_MISMATCH",
    // …or releasing a grant would leave no holder of the current org key.
    ORG_KEY_LAST_HOLDER: "ORG_KEY_LAST_HOLDER",
    // …or vault setup was retried after it already succeeded (treat as done).
    VAULT_ALREADY_CONFIGURED: "VAULT_ALREADY_CONFIGURED",
    GONE: "GONE",
    // Drop and Form availability, one code per refusal reason
    // (lib/drop/availability.ts maps each Drop reason to its status).
    DROP_NOT_READY: "DROP_NOT_READY",
    DROP_DISABLED: "DROP_DISABLED",
    DROP_EXPIRED: "DROP_EXPIRED",
    DOWNLOAD_LIMIT_REACHED: "DOWNLOAD_LIMIT_REACHED",
    TAKEN_DOWN: "TAKEN_DOWN",
    RATE_LIMITED: "RATE_LIMITED",

    // 5xx Server Errors
    INTERNAL_ERROR: "INTERNAL_ERROR",
    SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
} as const

type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes]

export function apiError(
    message: string,
    code: ErrorCode,
    requestId: string,
    status: number,
    details?: ApiErrorDetails,
): NextResponse<ApiErrorResponse> {
    const response: ApiErrorResponse = {
        error: {
            message,
            code,
            ...(details && (!Array.isArray(details) || details.length > 0) ? { details } : {}),
        },
        meta: {
            request_id: requestId,
        },
    }

    return NextResponse.json(response, { status })
}

export function zodErrorToDetails(error: ZodError): FieldIssue[] {
    return error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
    }))
}

function toWireUpgrade(details: UpgradeRequiredDetails): WireUpgradeDetails {
    return {
        scope: details.scope,
        current_tier: details.currentTier,
        suggested_tier: details.suggestedTier,
        ...(details.currentValue !== undefined ? { current_value: details.currentValue } : {}),
        ...(details.limitValue !== undefined ? { limit_value: details.limitValue } : {}),
    }
}

/**
 * The error response for anything a handler throws: request validation
 * (ZodError) is a 400 with per-field details, a typed ApiError keeps its
 * status, code and message, and anything else is logged and hidden behind a
 * generic 500.
 */
export function apiErrorFromUnknown(error: unknown, requestId: string): NextResponse<ApiErrorResponse> {
    if (error instanceof ZodError) {
        return apiError("Validation failed", ErrorCodes.VALIDATION_ERROR, requestId, 400, zodErrorToDetails(error))
    }

    if (error instanceof UpgradeRequiredError) {
        return apiError(error.message, ErrorCodes.UPGRADE_REQUIRED, requestId, error.statusCode, {
            upgrade: toWireUpgrade(error.details),
        })
    }

    if (error instanceof ApiError) {
        const code = (error.code as ErrorCode) || getCodeFromStatus(error.statusCode)
        const details = error instanceof ValidationError ? error.details : undefined
        return apiError(error.message, code, requestId, error.statusCode, details)
    }

    logger.error("Unexpected API error", error)
    return apiError("Internal server error", ErrorCodes.INTERNAL_ERROR, requestId, 500)
}

function getCodeFromStatus(status: number): ErrorCode {
    switch (status) {
        case 400:
            return ErrorCodes.INVALID_REQUEST
        case 401:
            return ErrorCodes.UNAUTHORIZED
        case 402:
            return ErrorCodes.UPGRADE_REQUIRED
        case 403:
            return ErrorCodes.FORBIDDEN
        case 404:
            return ErrorCodes.NOT_FOUND
        case 409:
            return ErrorCodes.CONFLICT
        case 410:
            return ErrorCodes.GONE
        case 429:
            return ErrorCodes.RATE_LIMITED
        default:
            return ErrorCodes.INTERNAL_ERROR
    }
}

/**
 * Add standard API headers to a response
 */
export function withApiHeaders<T extends Response>(
    response: T,
    requestId: string,
    rateLimitHeaders?: Headers | null,
): T {
    response.headers.set("X-Request-Id", requestId)

    if (rateLimitHeaders) {
        rateLimitHeaders.forEach((value, key) => {
            response.headers.set(key, value)
        })
    }

    return response
}

export function withNoStore<T extends Response>(response: T): T {
    response.headers.set("Cache-Control", NO_STORE_HEADER_VALUE)
    response.headers.set("Pragma", "no-cache")
    response.headers.set("Expires", "0")
    return response
}

/**
 * Create a rate limit exceeded response
 */
export function apiRateLimitError(
    requestId: string,
    reset: Date,
    isMonthlyQuota: boolean = false,
): NextResponse<ApiErrorResponse> {
    const message = isMonthlyQuota
        ? "Monthly API request limit exceeded. Upgrade your plan for more requests."
        : "Too many requests. Please slow down."

    const response = apiError(message, ErrorCodes.RATE_LIMITED, requestId, 429)

    response.headers.set("Retry-After", Math.max(0, Math.ceil((reset.getTime() - Date.now()) / 1000)).toString())

    return response
}
