import { describe, expect, it } from "vitest"

import { ApiResponseError, readApiData, readApiError } from "@/lib/api/client"

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

describe("browser v1 envelope reader", () => {
    it("returns the data of a success", async () => {
        await expect(readApiData(json({ data: { id: "a" }, meta: { request_id: "r" } }), "x")).resolves.toEqual({
            id: "a",
        })
    })

    it("throws the server's message and code for an error", async () => {
        const error = await readApiData(
            json({ error: { message: "Drop not found", code: "NOT_FOUND" }, meta: { request_id: "r" } }, 404),
            "Unable to load",
        ).catch((e: unknown) => e)

        expect(error).toBeInstanceOf(ApiResponseError)
        expect(error).toMatchObject({ message: "Drop not found", status: 404, code: "NOT_FOUND", upgrade: null })
    })

    it("reads snake_case upgrade guidance into the camelCase details the UI takes", async () => {
        const error = await readApiError(
            json(
                {
                    error: {
                        message: "Upgrade",
                        code: "UPGRADE_REQUIRED",
                        details: {
                            upgrade: {
                                scope: "drop_file_size",
                                current_tier: "guest",
                                suggested_tier: "plus",
                                limit_value: 5,
                            },
                        },
                    },
                },
                402,
            ),
            "x",
        )

        expect(error.upgrade).toEqual({
            scope: "drop_file_size",
            currentTier: "guest",
            suggestedTier: "plus",
            limitValue: 5,
        })
    })

    it("ignores malformed upgrade guidance and falls back for non-API bodies", async () => {
        const malformed = await readApiError(
            json({ error: { message: "m", details: { upgrade: { scope: "x", current_tier: "gold" } } } }, 402),
            "x",
        )
        expect(malformed.upgrade).toBeNull()

        const html = await readApiData(new Response("<html>", { status: 502 }), "Unable to upload").catch(
            (e: unknown) => e,
        )
        expect(html).toMatchObject({ message: "Unable to upload (502)", status: 502, code: null })
    })

    it("treats a success without data as a server error", async () => {
        await expect(readApiData(json({ ok: true }), "x")).rejects.toThrow("unexpected response")
    })
})
