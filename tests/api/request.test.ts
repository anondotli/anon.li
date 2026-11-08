import { describe, expect, it } from "vitest"
import { z, ZodError } from "zod"

import {
    booleanQueryParam,
    paginationQuerySchema,
    parseJsonBody,
    parsePathParam,
    parseSearchParams,
} from "@/lib/api/request"
import { ValidationError } from "@/lib/errors"

const post = (body: string) => new Request("https://anon.li/api/v1/x", { method: "POST", body })
const get = (query: string) => new Request(`https://anon.li/api/v1/x?${query}`)

describe("parseJsonBody", () => {
    const schema = z.object({ name: z.string() }).strict()

    it("parses a body that matches the schema", async () => {
        await expect(parseJsonBody(post('{"name":"a"}'), schema)).resolves.toEqual({ name: "a" })
    })

    it("rejects malformed JSON as a field error on the body", async () => {
        const error = await parseJsonBody(post("{"), schema).catch((e: unknown) => e)
        expect(error).toBeInstanceOf(ValidationError)
        expect((error as ValidationError).details).toEqual([
            { field: "body", message: "Request body must be valid JSON" },
        ])
    })

    it("treats an empty body as absent, so only an optional schema accepts it", async () => {
        await expect(parseJsonBody(post(""), schema.optional())).resolves.toBeUndefined()
        await expect(parseJsonBody(post(""), schema)).rejects.toBeInstanceOf(ZodError)
    })

    it("rejects unknown fields on a strict schema", async () => {
        await expect(parseJsonBody(post('{"name":"a","extra":1}'), schema)).rejects.toBeInstanceOf(ZodError)
    })
})

describe("query and path parameters", () => {
    it("defaults pagination and rejects out-of-range values", () => {
        expect(parseSearchParams(get(""), paginationQuerySchema)).toEqual({ limit: 50, offset: 0 })
        expect(parseSearchParams(get("limit=&offset="), paginationQuerySchema)).toEqual({ limit: 50, offset: 0 })
        expect(parseSearchParams(get("limit=10&offset=20"), paginationQuerySchema)).toEqual({ limit: 10, offset: 20 })
        expect(() => parseSearchParams(get("limit=101"), paginationQuerySchema)).toThrow(ZodError)
        expect(() => parseSearchParams(get("limit=0"), paginationQuerySchema)).toThrow(ZodError)
        expect(() => parseSearchParams(get("offset=-1"), paginationQuerySchema)).toThrow(ZodError)
        expect(() => parseSearchParams(get("limit=ten"), paginationQuerySchema)).toThrow(ZodError)
    })

    it("reads true/false flags strictly", () => {
        const schema = z.object({ unread_only: booleanQueryParam })
        expect(parseSearchParams(get(""), schema)).toEqual({ unread_only: false })
        expect(parseSearchParams(get("unread_only=true"), schema)).toEqual({ unread_only: true })
        expect(parseSearchParams(get("unread_only=false"), schema)).toEqual({ unread_only: false })
        expect(() => parseSearchParams(get("unread_only=1"), schema)).toThrow(ZodError)
    })

    it("reports an invalid path parameter against its name", () => {
        const error = (() => {
            try {
                return parsePathParam("BAD", z.string().regex(/^[a-z]+$/, "invalid id"), "id")
            } catch (e) {
                return e
            }
        })()
        expect(error).toBeInstanceOf(ValidationError)
        expect((error as ValidationError).details).toEqual([{ field: "id", message: "invalid id" }])
    })
})
