/**
 *
 * Orchestration contract for ensureIdentityKeypair: it provisions + publishes a
 * keypair only when none exists or the stored one is stale, and is otherwise a
 * no-op. (Wiring it fail-open into the unlock flow is the provider's job.)
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { readVaultApiData, provisionIdentityKeypair, recoverIdentityPrivateKey } = vi.hoisted(() => ({
    readVaultApiData: vi.fn(),
    provisionIdentityKeypair: vi.fn(),
    recoverIdentityPrivateKey: vi.fn(),
}))

vi.mock("@/lib/vault/api.client", () => ({ readVaultApiData }))
vi.mock("@/lib/vault/identity-keypair", () => ({ provisionIdentityKeypair, recoverIdentityPrivateKey }))

import { ensureIdentityKeypair } from "@/lib/vault/identity-keys.client"

const vaultKey = {} as unknown as CryptoKey

beforeEach(() => {
    vi.clearAllMocks()
})

describe("ensureIdentityKeypair", () => {
    it("no-ops when an up-to-date keypair already exists", async () => {
        readVaultApiData.mockResolvedValueOnce({
            identityPublicKey: "EXISTING_PUB",
            wrappedIdentityPrivateKey: "wrapped",
            identityKeyGeneration: 4,
        })

        const result = await ensureIdentityKeypair(vaultKey, 4, "vault-1")

        expect(result).toBe("EXISTING_PUB")
        expect(provisionIdentityKeypair).not.toHaveBeenCalled()
        expect(readVaultApiData).toHaveBeenCalledTimes(1) // GET only, no POST
    })

    it("provisions + publishes when no keypair exists yet", async () => {
        readVaultApiData
            .mockResolvedValueOnce({
                identityPublicKey: null,
                wrappedIdentityPrivateKey: null,
                identityKeyGeneration: null,
            })
            .mockResolvedValueOnce({ identityPublicKey: "NEW_PUB" })
        provisionIdentityKeypair.mockResolvedValue({
            identityPublicKey: "NEW_PUB",
            wrappedIdentityPrivateKey: "NEW_WRAPPED",
        })

        const result = await ensureIdentityKeypair(vaultKey, 1, "vault-1")

        expect(provisionIdentityKeypair).toHaveBeenCalledWith(vaultKey)
        expect(result).toBe("NEW_PUB")

        const [, postInit] = readVaultApiData.mock.calls[1]!
        expect(postInit.method).toBe("POST")
        expect(JSON.parse(postInit.body)).toEqual({
            identityPublicKey: "NEW_PUB",
            wrappedIdentityPrivateKey: "NEW_WRAPPED",
            vaultId: "vault-1",
            vaultGeneration: 1,
        })
    })

    it("shares one run between concurrent callers, so that only one pair is published", async () => {
        const none = { identityPublicKey: null, wrappedIdentityPrivateKey: null, identityKeyGeneration: null }
        readVaultApiData.mockImplementation(async (_input: string, init?: RequestInit) =>
            init?.method === "POST" ? {} : none,
        )
        let pairs = 0
        provisionIdentityKeypair.mockImplementation(async () => ({
            identityPublicKey: `PUB_${++pairs}`,
            wrappedIdentityPrivateKey: "WRAPPED",
        }))

        const keys = await Promise.all([
            ensureIdentityKeypair(vaultKey, 1, "vault-1"),
            ensureIdentityKeypair(vaultKey, 1, "vault-1"),
        ])

        expect(keys).toEqual(["PUB_1", "PUB_1"])
        expect(readVaultApiData.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1)

        // A finished run is not remembered: the next caller checks the server again.
        readVaultApiData.mockClear()
        await ensureIdentityKeypair(vaultKey, 1, "vault-1")
        expect(readVaultApiData).toHaveBeenCalled()
    })

    it("uses the pair another tab published first", async () => {
        readVaultApiData
            .mockResolvedValueOnce({
                identityPublicKey: null,
                wrappedIdentityPrivateKey: null,
                identityKeyGeneration: null,
            })
            .mockRejectedValueOnce(new Error("An identity key is already published"))
            .mockResolvedValueOnce({
                identityPublicKey: "OTHER_TAB",
                wrappedIdentityPrivateKey: "w",
                identityKeyGeneration: 1,
            })
        provisionIdentityKeypair.mockResolvedValue({ identityPublicKey: "MINE", wrappedIdentityPrivateKey: "w" })

        await expect(ensureIdentityKeypair(vaultKey, 1, "vault-1")).resolves.toBe("OTHER_TAB")
        expect(readVaultApiData).toHaveBeenCalledTimes(3)
    })

    it("re-publishes the SAME keypair when only the generation moved (vault password change)", async () => {
        readVaultApiData
            .mockResolvedValueOnce({
                identityPublicKey: "KEPT_PUB",
                wrappedIdentityPrivateKey: "KEPT_WRAPPED",
                identityKeyGeneration: 2,
            })
            .mockResolvedValueOnce({ identityPublicKey: "KEPT_PUB" })
        recoverIdentityPrivateKey.mockResolvedValue("private-key")

        const result = await ensureIdentityKeypair(vaultKey, 3, "vault-1")

        // Generating a new pair would orphan the org member keys sealed to KEPT_PUB.
        expect(recoverIdentityPrivateKey).toHaveBeenCalledWith("KEPT_WRAPPED", vaultKey)
        expect(provisionIdentityKeypair).not.toHaveBeenCalled()
        expect(result).toBe("KEPT_PUB")
        const [, postInit] = readVaultApiData.mock.calls[1]!
        expect(JSON.parse(postInit.body)).toEqual({
            identityPublicKey: "KEPT_PUB",
            wrappedIdentityPrivateKey: "KEPT_WRAPPED",
            vaultId: "vault-1",
            vaultGeneration: 3,
        })
    })

    it("re-provisions when the stored keypair no longer unwraps under the vault key", async () => {
        recoverIdentityPrivateKey.mockRejectedValue(new Error("OperationError"))
        readVaultApiData
            .mockResolvedValueOnce({
                identityPublicKey: "OLD_PUB",
                wrappedIdentityPrivateKey: "old",
                identityKeyGeneration: 2,
            })
            .mockResolvedValueOnce({ identityPublicKey: "ROTATED_PUB" })
        provisionIdentityKeypair.mockResolvedValue({
            identityPublicKey: "ROTATED_PUB",
            wrappedIdentityPrivateKey: "ROTATED_WRAPPED",
        })

        const result = await ensureIdentityKeypair(vaultKey, 3, "vault-1") // current gen 3, stored gen 2

        expect(recoverIdentityPrivateKey).toHaveBeenCalledWith("old", vaultKey)
        expect(provisionIdentityKeypair).toHaveBeenCalledOnce()
        expect(result).toBe("ROTATED_PUB")
        expect(readVaultApiData).toHaveBeenCalledTimes(2) // GET + POST
    })
})
