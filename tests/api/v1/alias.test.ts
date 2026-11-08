/**
 * Contract tests for /api/v1/alias and /api/v1/alias/:id: the response
 * envelope, status codes, snake_case fields and validation errors.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DELETE, GET as GET_ONE, PATCH } from "@/app/api/v1/alias/[id]/route"
import { GET, POST } from "@/app/api/v1/alias/route"
import { UpgradeRequiredError } from "@/lib/errors"
import { apiRequest, expectData, expectError, expectList, expectSnakeCase, params } from "@/tests/helpers/api"

const { AliasService, resolveAlias, getAliasById } = vi.hoisted(() => ({
    AliasService: {
        getAliases: vi.fn(),
        countAliases: vi.fn(),
        createAlias: vi.fn(),
        updateAlias: vi.fn(),
        deleteAlias: vi.fn(),
    },
    resolveAlias: vi.fn(),
    getAliasById: vi.fn(),
}))

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => ({
        userId: "user-1",
        organizationId: null,
        orgRole: null,
    })),
)
vi.mock("@/lib/services/alias", () => ({ AliasService }))
vi.mock("@/lib/data/alias", () => ({ resolveAlias, getAliasById }))


const row = {
    id: "alias-1",
    email: "abc@anon.li",
    active: true,
    encryptedLabel: null,
    encryptedNote: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
}

const encryptedLabel = JSON.stringify({ v: 1, alg: "AES-256-GCM", iv: "abcdefghijklmnop", ct: "ciphertext" })

beforeEach(() => {
    AliasService.getAliases.mockResolvedValue([row])
    AliasService.countAliases.mockResolvedValue(3)
    AliasService.createAlias.mockResolvedValue(row)
    resolveAlias.mockResolvedValue(row)
    getAliasById.mockResolvedValue(row)
})

describe("GET /api/v1/alias", () => {
    it("returns a page of addy-shaped aliases", async () => {
        const { data, meta } = await expectList(await GET(apiRequest("GET", "/api/v1/alias?limit=1&offset=1")))

        expect(meta).toMatchObject({ total: 3, limit: 1, offset: 1, has_more: true })
        expect(data).toEqual([
            {
                id: "alias-1",
                email: "abc@anon.li",
                active: true,
                description: null,
                label: null,
                note: null,
                encrypted_label: null,
                encrypted_note: null,
                metadata_version: 1,
                created_at: "2026-01-01T00:00:00.000Z",
                updated_at: "2026-01-02T00:00:00.000Z",
            },
        ])
        expect(AliasService.getAliases).toHaveBeenCalledWith(expect.anything(), { limit: 1, offset: 1 })
    })

    it("rejects an out-of-range page size", async () => {
        await expectError(await GET(apiRequest("GET", "/api/v1/alias?limit=500")), 400, {
            code: "VALIDATION_ERROR",
            fields: ["limit"],
        })
    })
})

describe("POST /api/v1/alias", () => {
    it("creates an alias with 201", async () => {
        const data = await expectData(
            await POST(apiRequest("POST", "/api/v1/alias", { format: "custom", local_part: "shop" })),
            201,
        )

        expectSnakeCase(data)
        expect(data.id).toBe("alias-1")
        expect(AliasService.createAlias).toHaveBeenCalledWith(expect.anything(), {
            domain: "anon.li",
            format: "CUSTOM",
            localPart: "shop",
            recipientIds: undefined,
            recipientEmail: undefined,
        })
    })

    it("generates a random alias from an empty body", async () => {
        await expectData(await POST(apiRequest("POST", "/api/v1/alias?generate=true")), 201)
        expect(AliasService.createAlias).toHaveBeenCalledWith(expect.anything(), {
            domain: "anon.li",
            format: "RANDOM",
            recipientIds: undefined,
            recipientEmail: undefined,
        })
    })

    it("points metadata on create at the encrypted PATCH flow", async () => {
        const error = await expectError(await POST(apiRequest("POST", "/api/v1/alias", { label: "Shopping" })), 400, {
            code: "VALIDATION_ERROR",
            fields: ["label"],
        })
        expect(JSON.stringify(error.details)).toContain("PATCH encrypted_label")
        expect(AliasService.createAlias).not.toHaveBeenCalled()
    })

    it("rejects unknown fields and malformed JSON", async () => {
        await expectError(await POST(apiRequest("POST", "/api/v1/alias", { localPart: "shop" })), 400, {
            code: "VALIDATION_ERROR",
        })
        await expectError(await POST(apiRequest("POST", "/api/v1/alias", "{")), 400, {
            code: "VALIDATION_ERROR",
            fields: ["body"],
        })
    })

    it("reports a plan limit as 402 UPGRADE_REQUIRED", async () => {
        AliasService.createAlias.mockRejectedValue(
            new UpgradeRequiredError("Random alias limit reached", {
                scope: "alias_random",
                currentTier: "free",
                suggestedTier: "plus",
                currentValue: 10,
                limitValue: 10,
            }),
        )

        const error = await expectError(await POST(apiRequest("POST", "/api/v1/alias", {})), 402, {
            code: "UPGRADE_REQUIRED",
        })
        expect(error.details).toEqual({
            upgrade: {
                scope: "alias_random",
                current_tier: "free",
                suggested_tier: "plus",
                current_value: 10,
                limit_value: 10,
            },
        })
    })
})

describe("/api/v1/alias/:id", () => {
    it("returns one alias, or 404 in the error envelope", async () => {
        const data = await expectData(
            await GET_ONE(apiRequest("GET", "/api/v1/alias/alias-1"), params({ id: "alias-1" })),
        )
        expect(data.email).toBe("abc@anon.li")

        resolveAlias.mockResolvedValue(null)
        await expectError(await GET_ONE(apiRequest("GET", "/api/v1/alias/x"), params({ id: "x" })), 404, {
            code: "NOT_FOUND",
            message: "Alias not found",
        })
    })

    it("applies encrypted metadata and an idempotent active flag", async () => {
        await expectData(
            await PATCH(
                apiRequest("PATCH", "/api/v1/alias/alias-1", { active: false, encrypted_label: encryptedLabel }),
                params({ id: "alias-1" }),
            ),
        )
        expect(AliasService.updateAlias).toHaveBeenCalledWith(expect.anything(), "alias-1", {
            active: false,
            encryptedLabel,
            clearLegacyLabel: true,
        })
    })

    it("rejects plaintext metadata before touching the alias", async () => {
        await expectError(
            await PATCH(apiRequest("PATCH", "/api/v1/alias/alias-1", { note: "hi" }), params({ id: "alias-1" })),
            400,
            { code: "VALIDATION_ERROR", fields: ["note"] },
        )
        expect(resolveAlias).not.toHaveBeenCalled()
        expect(AliasService.updateAlias).not.toHaveBeenCalled()
    })

    it("treats an empty PATCH as a read", async () => {
        await expectData(await PATCH(apiRequest("PATCH", "/api/v1/alias/alias-1", {}), params({ id: "alias-1" })))
        expect(AliasService.updateAlias).not.toHaveBeenCalled()
    })

    it("answers DELETE with the deleted id", async () => {
        const data = await expectData(
            await DELETE(apiRequest("DELETE", "/api/v1/alias/abc@anon.li"), params({ id: "abc@anon.li" })),
        )
        expect(data).toEqual({ id: "alias-1", deleted: true })
        expect(AliasService.deleteAlias).toHaveBeenCalledWith(expect.anything(), "alias-1")
    })
})
