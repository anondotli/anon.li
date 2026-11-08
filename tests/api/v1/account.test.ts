/**
 * Contract tests for the account-side v1 routes: /api-key, /checkout,
 * /vault/drop-keys and /vault/unlock.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DELETE as DELETE_KEY } from "@/app/api/v1/api-key/[id]/route"
import { GET as LIST_KEYS, POST as CREATE_KEY } from "@/app/api/v1/api-key/route"
import { POST as CHECKOUT } from "@/app/api/v1/checkout/route"
import { GET as GET_DROP_KEYS, POST as STORE_DROP_KEY } from "@/app/api/v1/vault/drop-keys/route"
import { POST as UNLOCK } from "@/app/api/v1/vault/unlock/route"
import { apiRequest, expectData, expectError, expectList, params } from "@/tests/helpers/api"

const h = vi.hoisted(() => ({
    context: { userId: "user-1", organizationId: null as string | null, orgRole: null as "member" | null },
    getApiKeys: vi.fn(),
    ApiKeyService: { createWithMetadata: vi.fn(), delete: vi.fn() },
    createPersonalCheckoutSession: vi.fn(),
    listScopedDropKeys: vi.fn(),
    getScopedDropKey: vi.fn(),
    storeScopedDropKey: vi.fn(),
    unlockWithAuthSecret: vi.fn(),
}))

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => h.context),
)
vi.mock("@/lib/data/api-key", () => ({ getApiKeys: h.getApiKeys }))
vi.mock("@/lib/services/api-key", () => ({ ApiKeyService: h.ApiKeyService }))
vi.mock("@/lib/services/billing/checkout", () => ({ createPersonalCheckoutSession: h.createPersonalCheckoutSession }))
vi.mock("@/lib/services/vault/owner-keys", () => ({
    listScopedDropKeys: h.listScopedDropKeys,
    getScopedDropKey: h.getScopedDropKey,
    storeScopedDropKey: h.storeScopedDropKey,
}))
vi.mock("@/lib/services/vault/account", () => ({ unlockWithAuthSecret: h.unlockWithAuthSecret }))

const created = new Date("2026-01-01T00:00:00.000Z")
const dropKey = {
    dropId: "drop-1",
    wrappedKey: "wrapped",
    vaultGeneration: 2,
    organizationId: null,
    orgKeyGeneration: null,
}

beforeEach(() => {
    h.context.organizationId = null
    h.context.orgRole = null
})

describe("/api/v1/api-key", () => {
    it("lists keys without their secrets", async () => {
        h.getApiKeys.mockResolvedValue([
            { id: "k1", keyPrefix: "ak_1234567", label: "CLI", createdAt: created, lastUsedAt: null, expiresAt: null },
        ])
        const { data } = await expectList(await LIST_KEYS(apiRequest("GET", "/api/v1/api-key")))
        expect(data).toEqual([
            {
                id: "k1",
                key_prefix: "ak_1234567",
                label: "CLI",
                created_at: "2026-01-01T00:00:00.000Z",
                last_used_at: null,
                expires_at: null,
            },
        ])
    })

    it("creates a key with 201 and shows the raw key once", async () => {
        h.ApiKeyService.createWithMetadata.mockResolvedValue({
            id: "k1",
            key: "ak_secret",
            keyPrefix: "ak_secret",
            label: "CLI",
            createdAt: created,
            expiresAt: null,
        })
        const data = await expectData(await CREATE_KEY(apiRequest("POST", "/api/v1/api-key", { label: "CLI" })), 201)
        expect(data.key).toBe("ak_secret")
    })

    it("validates expires_in_days against its field", async () => {
        await expectError(await CREATE_KEY(apiRequest("POST", "/api/v1/api-key", { expires_in_days: 0 })), 400, {
            code: "VALIDATION_ERROR",
            fields: ["expires_in_days"],
        })
    })

    it("answers DELETE with the deleted id", async () => {
        const data = await expectData(
            await DELETE_KEY(apiRequest("DELETE", "/api/v1/api-key/k1"), params({ id: "k1" })),
        )
        expect(data).toEqual({ id: "k1", deleted: true })
    })
})

describe("/api/v1/checkout", () => {
    it("maps promo_code and accepts every purchasable product, Form included", async () => {
        h.createPersonalCheckoutSession.mockResolvedValue("https://checkout.stripe.com/c/1")
        const data = await expectData(
            await CHECKOUT(
                apiRequest("POST", "/api/v1/checkout", {
                    product: "form",
                    tier: "plus",
                    frequency: "yearly",
                    promo_code: "LAUNCH",
                }),
            ),
        )
        expect(data).toEqual({ url: "https://checkout.stripe.com/c/1" })
        expect(h.createPersonalCheckoutSession).toHaveBeenCalledWith({
            userId: "user-1",
            product: "form",
            tier: "plus",
            frequency: "yearly",
            promoCode: "LAUNCH",
            flow: "api",
        })
    })

    it("rejects the old camelCase promoCode", async () => {
        await expectError(
            await CHECKOUT(
                apiRequest("POST", "/api/v1/checkout", {
                    product: "bundle",
                    tier: "pro",
                    frequency: "monthly",
                    promoCode: "LAUNCH",
                }),
            ),
            400,
            { code: "VALIDATION_ERROR" },
        )
    })

    it("refuses a team API key", async () => {
        h.context.organizationId = "org-1"
        h.context.orgRole = "member"
        await expectError(
            await CHECKOUT(
                apiRequest("POST", "/api/v1/checkout", { product: "bundle", tier: "pro", frequency: "monthly" }),
            ),
            403,
            { code: "FORBIDDEN" },
        )
        expect(h.createPersonalCheckoutSession).not.toHaveBeenCalled()
    })
})

describe("/api/v1/vault/drop-keys", () => {
    it("lists keys, or reads one by drop_id", async () => {
        h.listScopedDropKeys.mockResolvedValue([dropKey])
        const list = await expectData<unknown[]>(await GET_DROP_KEYS(apiRequest("GET", "/api/v1/vault/drop-keys")))
        expect(list).toEqual([{ drop_id: "drop-1", wrapped_key: "wrapped", vault_generation: 2 }])

        h.getScopedDropKey.mockResolvedValue(dropKey)
        const one = await expectData(await GET_DROP_KEYS(apiRequest("GET", "/api/v1/vault/drop-keys?drop_id=drop-1")))
        expect(one).toEqual({ drop_id: "drop-1", wrapped_key: "wrapped", vault_generation: 2 })
        expect(h.getScopedDropKey).toHaveBeenCalledWith(expect.anything(), "drop-1")
    })

    it("rejects a malformed drop_id against its field", async () => {
        await expectError(
            await GET_DROP_KEYS(apiRequest("GET", `/api/v1/vault/drop-keys?drop_id=${"x".repeat(65)}`)),
            400,
            {
                code: "VALIDATION_ERROR",
                fields: ["drop_id"],
            },
        )
    })

    it("stores a key with 201", async () => {
        h.storeScopedDropKey.mockResolvedValue({ dropId: "drop-1", vaultGeneration: 2, orgBinding: null })
        const data = await expectData(
            await STORE_DROP_KEY(
                apiRequest("POST", "/api/v1/vault/drop-keys", {
                    drop_id: "drop-1",
                    wrapped_key: "wrapped-key-123456789012345678901234",
                    vault_id: "cmau000000000000000000001",
                    vault_generation: 2,
                }),
            ),
            201,
        )
        expect(data).toEqual({ drop_id: "drop-1", vault_generation: 2 })
    })

    it("names the missing fields of an incomplete store request", async () => {
        await expectError(
            await STORE_DROP_KEY(apiRequest("POST", "/api/v1/vault/drop-keys", { drop_id: "drop-1" })),
            400,
            {
                code: "VALIDATION_ERROR",
                fields: ["wrapped_key", "vault_id", "vault_generation"],
            },
        )
    })
})

describe("/api/v1/vault/unlock", () => {
    it("requires auth_secret", async () => {
        await expectError(await UNLOCK(apiRequest("POST", "/api/v1/vault/unlock", {})), 400, {
            code: "VALIDATION_ERROR",
            fields: ["auth_secret"],
        })
        expect(h.unlockWithAuthSecret).not.toHaveBeenCalled()
    })
})
