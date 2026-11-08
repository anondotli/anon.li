import "server-only"

import { z } from "zod"

import { ValidationError } from "@/lib/errors"

/**
 * Request parsing for v1 routes. Every helper throws on bad input — a ZodError
 * or a ValidationError — which withPolicy renders as a 400 "Validation failed"
 * with per-field details, so no route words its own validation failure.
 */

/**
 * Parse a JSON request body against `schema`. An empty body parses as
 * `undefined`, so a schema that accepts it (`.optional()`) makes the body
 * optional; malformed JSON is rejected before the schema runs.
 */
export async function parseJsonBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S>> {
    const text = await request.text()
    let body: unknown
    if (text.trim()) {
        try {
            body = JSON.parse(text)
        } catch {
            throw ValidationError.field("body", "Request body must be valid JSON")
        }
    }
    return schema.parse(body)
}

/** Parse the query string against `schema`; a repeated parameter keeps its last value. */
export function parseSearchParams<S extends z.ZodType>(request: Request, schema: S): z.output<S> {
    return schema.parse(Object.fromEntries(new URL(request.url).searchParams))
}

/** Validate one path parameter, reporting a failure against its name. */
export function parsePathParam<S extends z.ZodType>(value: string, schema: S, name: string): z.output<S> {
    const parsed = schema.safeParse(value)
    if (!parsed.success) {
        throw ValidationError.field(name, parsed.error.issues[0]?.message ?? "Invalid value")
    }
    return parsed.data
}

/** An integer query parameter; absent or empty takes the default. */
function integerParam(min: number, max: number, fallback: number) {
    return z.preprocess(
        (value) => (value === "" ? undefined : value),
        z.coerce.number().int().min(min).max(max).default(fallback),
    )
}

/** `limit` (1–100) and `offset` query parameters shared by every paginated list. */
export const paginationQuerySchema = z.object({
    limit: integerParam(1, 100, 50),
    offset: integerParam(0, Number.MAX_SAFE_INTEGER, 0),
})

/** A `true`/`false` query flag; absent means false. */
export const booleanQueryParam = z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true")
