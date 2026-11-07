/**
 * Server contract for personal owner-key WRITES on /api/vault/drop-keys and
 * /api/vault/form-keys: a key is stored only for the caller's own personal
 * resource and only when it is wrapped to the caller's current vault. During
 * vault migration (?migration=1) a Drop deleted meanwhile is skipped instead
 * of failing the whole re-wrap.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { getVaultSession, enforceVaultRequestGuards, prisma, persistOwnedDropKey, persistOwnedFormKey } = vi.hoisted(
    () => ({
        getVaultSession: vi.fn(),
        enforceVaultRequestGuards: vi.fn(),
        persistOwnedDropKey: vi.fn(),
        persistOwnedFormKey: vi.fn(),
        prisma: {
            userSecurity: { findUnique: vi.fn() },
            drop: { findFirst: vi.fn() },
            form: { findFirst: vi.fn() },
        },
    }),
)

vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/vault/server", () => ({ getVaultSession }))
vi.mock("@/lib/vault/http", () => ({ enforceVaultRequestGuards }))
vi.mock("@/lib/vault/api", () => ({ logVaultError: vi.fn(), logVaultWarn: vi.fn() }))
vi.mock("@/lib/vault/drop-owner-keys", () => ({
    persistOwnedDropKey,
    DropOwnerKeyConflictError: class DropOwnerKeyConflictError extends Error {},
}))
vi.mock("@/lib/vault/form-owner-keys", () => ({
    persistOwnedFormKey,
    FormOwnerKeyConflictError: class FormOwnerKeyConflictError extends Error {},
}))

import { POST as postDropKey } from "@/app/api/vault/drop-keys/route"
import { POST as postFormKey } from "@/app/api/vault/form-keys/route"
import { DropOwnerKeyConflictError } from "@/lib/vault/drop-owner-keys"

const VAULT_ID = "cmau000000000000000000001"
const WRAPPED_KEY = "wrapped-key-123456789012345678901234"

function dropKeyRequest(overrides: Record<string, unknown> = {}, query = "") {
    return new Request(`https://anon.li/api/vault/drop-keys${query}`, {
        method: "POST",
        body: JSON.stringify({
            dropId: "drop-1",
            wrappedKey: WRAPPED_KEY,
            vaultId: VAULT_ID,
            vaultGeneration: 3,
            ...overrides,
        }),
    })
}

function formKeyRequest(query = "") {
    return new Request(`https://anon.li/api/vault/form-keys${query}`, {
        method: "POST",
        body: JSON.stringify({ formId: "form-1", wrappedKey: WRAPPED_KEY, vaultId: VAULT_ID, vaultGeneration: 3 }),
    })
}

beforeEach(() => {
    enforceVaultRequestGuards.mockResolvedValue(null)
    getVaultSession.mockResolvedValue({ user: { id: "user-1" }, session: { id: "session-1" } })
    prisma.userSecurity.findUnique.mockResolvedValue({ id: VAULT_ID, vaultGeneration: 3 })
    prisma.drop.findFirst.mockResolvedValue({ id: "drop-1" })
    prisma.form.findFirst.mockResolvedValue({ id: "form-1" })
    persistOwnedDropKey.mockResolvedValue(undefined)
    persistOwnedFormKey.mockResolvedValue(undefined)
})

describe("POST /api/vault/drop-keys", () => {
    it("stores the key for the caller's own personal drop", async () => {
        const response = await postDropKey(dropKeyRequest())

        expect(response.status).toBe(200)
        expect((await response.json()).data).toEqual({ dropId: "drop-1", vaultGeneration: 3 })
        expect(prisma.drop.findFirst).toHaveBeenCalledWith({
            where: { id: "drop-1", userId: "user-1", organizationId: null },
            select: { id: true },
        })
        expect(persistOwnedDropKey).toHaveBeenCalledWith(prisma, "user-1", "drop-1", WRAPPED_KEY, 3)
    })

    it("404s a drop the caller doesn't own personally", async () => {
        prisma.drop.findFirst.mockResolvedValue(null)

        const response = await postDropKey(dropKeyRequest())

        expect(response.status).toBe(404)
        expect((await response.json()).error.message).toBe("Drop not found")
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    it("skips a drop deleted during vault migration instead of failing", async () => {
        prisma.drop.findFirst.mockResolvedValue(null)

        const response = await postDropKey(dropKeyRequest({}, "?migration=1"))

        expect(response.status).toBe(200)
        expect((await response.json()).data).toEqual({ dropId: "drop-1", vaultGeneration: 3, skipped: true })
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    it("rejects a key wrapped to a stale vault generation", async () => {
        const response = await postDropKey(dropKeyRequest({ vaultGeneration: 2 }))

        expect(response.status).toBe(409)
        expect((await response.json()).error.message).toBe("Vault generation mismatch")
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    it("rejects a key wrapped to another vault", async () => {
        const response = await postDropKey(dropKeyRequest({ vaultId: "cmau000000000000000000002" }))

        expect(response.status).toBe(409)
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    it("404s when the vault isn't configured", async () => {
        prisma.userSecurity.findUnique.mockResolvedValue(null)

        expect((await postDropKey(dropKeyRequest())).status).toBe(404)
        expect(persistOwnedDropKey).not.toHaveBeenCalled()
    })

    it("hides an existing key owned by someone else behind a 404", async () => {
        persistOwnedDropKey.mockRejectedValue(new DropOwnerKeyConflictError())

        const response = await postDropKey(dropKeyRequest())

        expect(response.status).toBe(404)
        expect((await response.json()).error.message).toBe("Drop key not found")
    })

    it("rejects a malformed body before touching the database", async () => {
        const response = await postDropKey(dropKeyRequest({ wrappedKey: "not base64url!" }))

        expect(response.status).toBe(400)
        expect(prisma.userSecurity.findUnique).not.toHaveBeenCalled()
    })
})

describe("POST /api/vault/form-keys", () => {
    it("stores the key for the caller's own personal form", async () => {
        const response = await postFormKey(formKeyRequest())

        expect(response.status).toBe(200)
        expect((await response.json()).data).toEqual({ formId: "form-1", vaultGeneration: 3 })
        expect(persistOwnedFormKey).toHaveBeenCalledWith(prisma, "user-1", "form-1", WRAPPED_KEY, 3)
    })

    it("never skips a missing form, even during migration", async () => {
        prisma.form.findFirst.mockResolvedValue(null)

        const response = await postFormKey(formKeyRequest("?migration=1"))

        expect(response.status).toBe(404)
        expect((await response.json()).error.message).toBe("Form not found")
        expect(persistOwnedFormKey).not.toHaveBeenCalled()
    })
})
