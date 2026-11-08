import { expect } from "vitest"

/**
 * Helpers for v1 contract tests: build requests and assert the response
 * envelope documented in content/docs/api/index.mdx.
 */

const ORIGIN = "https://anon.li"

/** A request to a v1 path; a non-string body is sent as JSON. */
export function apiRequest(method: string, path: string, body?: unknown, headers?: HeadersInit): Request {
    return new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    })
}

/** Route context for a dynamic segment, as Next.js passes it. */
export function params<T extends Record<string, string>>(values: T) {
    return { params: Promise.resolve(values) }
}

/** Assert a success envelope with the given status and return its `data`. */
export async function expectData<T = Record<string, unknown>>(response: Response, status = 200): Promise<T> {
    const body = await response.json()
    expect(response.status, JSON.stringify(body)).toBe(status)
    expect(body).toEqual({ data: expect.anything(), meta: expect.objectContaining({ request_id: expect.any(String) }) })
    return body.data as T
}

/** Assert a list envelope and return `{ data, meta }`. */
export async function expectList<T = Record<string, unknown>>(response: Response) {
    const body = await response.json()
    expect(response.status, JSON.stringify(body)).toBe(200)
    expect(Array.isArray(body.data)).toBe(true)
    expect(body.meta).toEqual(
        expect.objectContaining({
            request_id: expect.any(String),
            total: expect.any(Number),
            limit: expect.any(Number),
            offset: expect.any(Number),
            has_more: expect.any(Boolean),
        }),
    )
    return body as { data: T[]; meta: Record<string, unknown> }
}

interface ExpectedError {
    code: string
    message?: string
    /** Fields that must appear in `details` (a validation failure). */
    fields?: string[]
}

/** Assert an error envelope and return its `error` object. */
export async function expectError(response: Response, status: number, expected: ExpectedError) {
    const body = await response.json()
    expect(response.status, JSON.stringify(body)).toBe(status)
    expect(body).toEqual({
        error: expect.objectContaining({ code: expected.code, message: expect.any(String) }),
        meta: { request_id: expect.any(String) },
    })
    if (expected.message) expect(body.error.message).toBe(expected.message)
    if (expected.fields) {
        expect(body.error.message).toBe("Validation failed")
        const fields = (body.error.details as { field: string }[]).map((detail) => detail.field)
        expect(fields).toEqual(expect.arrayContaining(expected.fields))
    }
    return body.error as { message: string; code: string; details?: unknown }
}

/** Assert that a JSON object (and every nested object) uses only snake_case keys. */
export function expectSnakeCase(value: unknown, path = "$"): void {
    if (Array.isArray(value)) {
        value.forEach((item, index) => expectSnakeCase(item, `${path}[${index}]`))
        return
    }
    if (value && typeof value === "object") {
        for (const [key, entry] of Object.entries(value)) {
            expect(key, `${path}.${key}`).toMatch(/^[a-z0-9]+(_[a-z0-9]+)*$/)
            expectSnakeCase(entry, `${path}.${key}`)
        }
    }
}
