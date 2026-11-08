import { describe, expect, it } from "vitest"
import { z } from "zod"

import { apiCreated, apiDeleted, apiErrorFromUnknown, apiFullList, apiList } from "@/lib/api/response"
import { ApiError, NotFoundError, UpgradeRequiredError, ValidationError } from "@/lib/errors"

describe("API success envelope", () => {
    it("answers a create with 201 and a DELETE with the deleted id", async () => {
        const created = apiCreated({ id: "a1" }, "req-test")
        expect(created.status).toBe(201)
        expect(await created.json()).toEqual({ data: { id: "a1" }, meta: { request_id: "req-test" } })

        const deleted = apiDeleted("a1", "req-test")
        expect(deleted.status).toBe(200)
        expect(await deleted.json()).toEqual({ data: { id: "a1", deleted: true }, meta: { request_id: "req-test" } })
    })

    it("reports pagination, and a whole collection as one complete page", async () => {
        const page = apiList([1, 2], "req-test", { total: 5, limit: 2, offset: 2 })
        expect((await page.json()).meta).toEqual({
            request_id: "req-test",
            total: 5,
            limit: 2,
            offset: 2,
            has_more: true,
        })

        const whole = apiFullList([1, 2, 3], "req-test")
        expect((await whole.json()).meta).toEqual({
            request_id: "req-test",
            total: 3,
            limit: 3,
            offset: 0,
            has_more: false,
        })
    })
})

describe("API error envelope", () => {
    it("reports plan limits as UPGRADE_REQUIRED with snake_case upgrade guidance", async () => {
        const response = apiErrorFromUnknown(
            new UpgradeRequiredError("File uploads require an upgrade.", {
                scope: "form_file_uploads",
                currentTier: "free",
                suggestedTier: "plus",
                currentValue: 10,
                limitValue: 0,
            }),
            "req-test",
        )

        expect(response.status).toBe(402)
        expect(await response.json()).toEqual({
            error: {
                message: "File uploads require an upgrade.",
                code: "UPGRADE_REQUIRED",
                details: {
                    upgrade: {
                        scope: "form_file_uploads",
                        current_tier: "free",
                        suggested_tier: "plus",
                        current_value: 10,
                        limit_value: 0,
                    },
                },
            },
            meta: { request_id: "req-test" },
        })
    })

    it("reports schema failures as 'Validation failed' with a detail per field", async () => {
        const schema = z.object({ email: z.string().email(), tags: z.array(z.string()) })
        const parsed = schema.safeParse({ email: "nope", tags: [1] })
        expect(parsed.success).toBe(false)

        const response = apiErrorFromUnknown(parsed.error, "req-test")
        expect(response.status).toBe(400)
        const body = await response.json()
        expect(body.error.message).toBe("Validation failed")
        expect(body.error.code).toBe("VALIDATION_ERROR")
        expect(body.error.details.map((detail: { field: string }) => detail.field)).toEqual(["email", "tags.0"])
    })

    it("keeps a single-field ValidationError's details, and omits details otherwise", async () => {
        const fieldError = await apiErrorFromUnknown(ValidationError.field("action", "Unknown action"), "r").json()
        expect(fieldError.error).toEqual({
            message: "Validation failed",
            code: "VALIDATION_ERROR",
            details: [{ field: "action", message: "Unknown action" }],
        })

        const plain = await apiErrorFromUnknown(new ValidationError("Captcha failed"), "r").json()
        expect(plain.error).toEqual({ message: "Captcha failed", code: "VALIDATION_ERROR" })
    })

    it("keeps a typed error's status and code, and derives a code from the status when it has none", async () => {
        const notFound = apiErrorFromUnknown(new NotFoundError("Drop not found"), "r")
        expect(notFound.status).toBe(404)
        expect((await notFound.json()).error).toEqual({ message: "Drop not found", code: "NOT_FOUND" })

        const bare = apiErrorFromUnknown(new ApiError("Pay up", 402), "r")
        expect((await bare.json()).error.code).toBe("UPGRADE_REQUIRED")
    })

    it("hides unexpected errors behind a generic 500", async () => {
        const response = apiErrorFromUnknown(new Error("connection string leaked"), "r")
        expect(response.status).toBe(500)
        expect((await response.json()).error).toEqual({ message: "Internal server error", code: "INTERNAL_ERROR" })
    })
})
