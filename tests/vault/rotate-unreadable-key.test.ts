/**
 * Rotation is how a removed member loses access, so one owner key that was never
 * wrapped to the team key (a client bug, or stored on purpose) must not block it.
 */
import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ readVaultApiData: vi.fn(), currentKey: null as CryptoKey | null }))

vi.mock("@/lib/vault/api.client", () => ({
    readVaultApiData: mocks.readVaultApiData,
    VaultApiError: class extends Error {},
}))
vi.mock("@/lib/vault/identity-keypair", () => ({ recoverIdentityPrivateKey: async () => "identity-private-key" }))
vi.mock("@/lib/vault/org-vault-key", async (original) => ({
    ...(await original<typeof import("@/lib/vault/org-vault-key")>()),
    unwrapOrgVaultKeyForMember: async () => mocks.currentKey,
    wrapOrgVaultKeyForMember: async (key: CryptoKey) => {
        newKeys.push(key)
        return { sealed: true }
    },
}))
vi.mock("@/lib/vault/sync", () => ({ broadcastVaultMessage: vi.fn() }))

import { unwrapVaultManagedKey, unwrapVaultPayload, wrapVaultManagedKey, wrapVaultPayload } from "@/lib/vault/crypto"
import { generateOrgVaultKey } from "@/lib/vault/org-vault-key"
import { clearOrgVaultKeyCache, rotateOrgVaultKey } from "@/lib/vault/org-vault.client"

const newKeys: CryptoKey[] = []
const sealed = JSON.stringify({ ephemeralPublicKey: "A".repeat(87), iv: "B".repeat(16), ciphertext: "C".repeat(40) })
const contentKey = crypto.getRandomValues(new Uint8Array(32))
const formKey = crypto.getRandomValues(new Uint8Array(138))

interface RekeyBody {
    dropKeys: { id: string; wrappedKey: string }[]
    formKeys: { id: string; wrappedKey: string }[]
}
let posted: RekeyBody | null

beforeEach(() => {
    clearOrgVaultKeyCache()
    newKeys.length = 0
    posted = null
})

it("re-encrypts the readable keys, sends the others back unchanged and counts them", async () => {
    const teamKey = await generateOrgVaultKey()
    const otherKey = await generateOrgVaultKey()
    mocks.currentKey = teamKey
    const drop = await wrapVaultManagedKey(contentKey.buffer, teamKey)
    const foreignDrop = await wrapVaultManagedKey(contentKey.buffer, otherKey)
    const garbageDrop = "A".repeat(54)
    const form = await wrapVaultPayload(formKey, teamKey)
    const foreignForm = await wrapVaultPayload(formKey, otherKey)

    mocks.readVaultApiData.mockImplementation(async (input: string, init?: RequestInit) => {
        if (input.startsWith("/api/vault/org-keys?")) {
            return { memberKey: { wrappedOrgVaultKey: sealed, orgKeyGeneration: 1 }, currentGeneration: 1 }
        }
        if (input === "/api/vault/identity") return { wrappedIdentityPrivateKey: "W".repeat(120) }
        if (input.startsWith("/api/vault/org-keys/members")) {
            return { members: [{ userId: "owner-1", identityPublicKey: "P".repeat(87) }] }
        }
        if (init?.method === "POST") {
            posted = JSON.parse(String(init.body)) as RekeyBody
            return {}
        }
        return {
            dropKeys: [
                { id: "foreign", wrappedKey: foreignDrop },
                { id: "garbage", wrappedKey: garbageDrop },
                { id: "ok", wrappedKey: drop },
            ],
            formKeys: [
                { id: "foreign", wrappedKey: foreignForm },
                { id: "ok", wrappedKey: form },
            ],
            aliasMetadata: [],
        }
    })

    await expect(rotateOrgVaultKey("org-1", {} as CryptoKey)).resolves.toEqual({
        generation: 2,
        members: 1,
        rekeyed: 2,
        unreadable: 3,
    })

    // The server requires every listed id exactly once.
    expect(posted!.dropKeys.map((key) => key.id)).toEqual(["foreign", "garbage", "ok"])
    expect(posted!.dropKeys.slice(0, 2).map((key) => key.wrappedKey)).toEqual([foreignDrop, garbageDrop])
    expect(posted!.formKeys[0]).toEqual({ id: "foreign", wrappedKey: foreignForm })

    const newKey = newKeys[0]!
    const openedDrop = await unwrapVaultManagedKey(posted!.dropKeys[2]!.wrappedKey, newKey)
    expect(new Uint8Array(await crypto.subtle.exportKey("raw", openedDrop))).toEqual(contentKey)
    expect(new Uint8Array(await unwrapVaultPayload(posted!.formKeys[1]!.wrappedKey, newKey))).toEqual(formKey)
})
