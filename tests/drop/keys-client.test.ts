/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ readVaultApiData: vi.fn(), observeOrgKeyGeneration: vi.fn() }))

vi.mock("@/lib/vault/api.client", () => ({ readVaultApiData: mocks.readVaultApiData }))
vi.mock("@/lib/vault/org-vault.client", () => ({ observeOrgKeyGeneration: mocks.observeOrgKeyGeneration }))

import { fetchWrappedDropKeys } from "@/lib/vault/drop-keys.client"

const record = (dropId: string) => ({ dropId, wrappedKey: `wrapped-${dropId}`, vaultGeneration: 1 })

describe("fetchWrappedDropKeys", () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it("asks the server again on every call, so a new or rotated key is never missing", async () => {
        mocks.readVaultApiData
            .mockResolvedValueOnce([record("drop-1")])
            .mockResolvedValueOnce([record("drop-2"), record("drop-1")])

        await expect(fetchWrappedDropKeys()).resolves.toHaveLength(1)
        await expect(fetchWrappedDropKeys()).resolves.toHaveLength(2)
        expect(mocks.readVaultApiData).toHaveBeenCalledTimes(2)
    })

    it("shares one request between concurrent callers", async () => {
        mocks.readVaultApiData.mockResolvedValue([record("drop-1")])

        const [first, second] = await Promise.all([fetchWrappedDropKeys(), fetchWrappedDropKeys()])

        expect(first).toEqual(second)
        expect(mocks.readVaultApiData).toHaveBeenCalledTimes(1)
    })

    it("rejects when the request fails, and recovers on the next call", async () => {
        mocks.readVaultApiData.mockRejectedValueOnce(new Error("Too many attempts"))
        await expect(fetchWrappedDropKeys()).rejects.toThrow("Too many attempts")

        mocks.readVaultApiData.mockResolvedValueOnce([record("drop-1")])
        await expect(fetchWrappedDropKeys()).resolves.toEqual([record("drop-1")])
    })

    it("reports the team key generation of every record", async () => {
        mocks.readVaultApiData.mockResolvedValue([
            { ...record("drop-1"), organizationId: "org-1", orgKeyGeneration: 2 },
        ])

        await fetchWrappedDropKeys()

        expect(mocks.observeOrgKeyGeneration).toHaveBeenCalledWith("org-1", 2)
    })
})
