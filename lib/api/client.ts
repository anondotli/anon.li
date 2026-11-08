import "client-only"

import type { UpgradeRequiredDetails } from "@/lib/errors"

/**
 * Browser-side reader for the v1 API envelope (content/docs/api/index.mdx):
 * a success carries `data`; an error carries `error: { message, code,
 * details? }`, with plan-limit guidance in `details.upgrade`.
 */

/** A v1 API error, with the server's message. */
export class ApiResponseError extends Error {
    constructor(
        message: string,
        readonly status: number,
        readonly code: string | null,
        /** Present when a plan limit refused the request (402 UPGRADE_REQUIRED). */
        readonly upgrade: UpgradeRequiredDetails | null,
    ) {
        super(message)
        this.name = "ApiResponseError"
    }
}

const TIERS = ["guest", "free", "plus", "pro"] as const
const SUGGESTED_TIERS = ["plus", "pro"] as const

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
    return typeof value === "string" && (values as readonly string[]).includes(value)
}

function isLimitValue(value: unknown): value is number | string | undefined {
    return value === undefined || typeof value === "number" || typeof value === "string"
}

/** The snake_case `details.upgrade` of an error, as the camelCase details the UI takes. */
function readUpgrade(details: unknown): UpgradeRequiredDetails | null {
    if (!details || typeof details !== "object" || Array.isArray(details)) return null
    const upgrade = (details as { upgrade?: unknown }).upgrade
    if (!upgrade || typeof upgrade !== "object") return null
    const { scope, current_tier, suggested_tier, current_value, limit_value } = upgrade as Record<string, unknown>
    if (
        typeof scope !== "string" ||
        !isOneOf(TIERS, current_tier) ||
        !isOneOf(SUGGESTED_TIERS, suggested_tier) ||
        !isLimitValue(current_value) ||
        !isLimitValue(limit_value)
    ) {
        return null
    }
    return {
        scope: scope as UpgradeRequiredDetails["scope"],
        currentTier: current_tier,
        suggestedTier: suggested_tier,
        ...(current_value !== undefined && { currentValue: current_value }),
        ...(limit_value !== undefined && { limitValue: limit_value }),
    }
}

/** The error a failed response describes; `fallback` when its body isn't an API error. */
export async function readApiError(response: Response, fallback: string): Promise<ApiResponseError> {
    const body: unknown = await response.json().catch(() => null)
    const error = body && typeof body === "object" ? (body as { error?: unknown }).error : null
    if (error && typeof error === "object") {
        const { message, code, details } = error as Record<string, unknown>
        if (typeof message === "string") {
            return new ApiResponseError(
                message,
                response.status,
                typeof code === "string" ? code : null,
                readUpgrade(details),
            )
        }
    }
    return new ApiResponseError(fallback, response.status, null, null)
}

/**
 * The `data` of a successful v1 response. A failed response throws its
 * ApiResponseError; a success without a `data` member is a server bug.
 */
export async function readApiData(response: Response, fallback: string): Promise<unknown> {
    if (!response.ok) throw await readApiError(response, `${fallback} (${response.status})`)
    const body: unknown = await response.json().catch(() => null)
    if (!body || typeof body !== "object" || !("data" in body)) {
        throw new ApiResponseError("The server returned an unexpected response", response.status, null, null)
    }
    return body.data
}
