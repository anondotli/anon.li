// @vitest-environment jsdom

import { expect, it, vi } from "vitest"

const createDropAction = vi.hoisted(() => vi.fn())
vi.mock("@/actions/drop", () => ({
    createDropAction,
    addFileToDropAction: vi.fn(),
    finishDropAction: vi.fn(),
    recordDownloadAction: vi.fn(),
}))

import { createDrop } from "@/lib/drop/actions.client"

it("keeps the error code, which tells the uploader to wrap a team key again", async () => {
    createDropAction.mockResolvedValue({ error: "Team key changed", code: "ORG_KEY_GENERATION_MISMATCH" })

    await expect(
        createDrop({ iv: "iv", wrappedKey: "key", vaultId: "vault-1", vaultGeneration: 1, orgKeyGeneration: 1 }),
    ).rejects.toMatchObject({ message: "Team key changed", code: "ORG_KEY_GENERATION_MISMATCH" })
})
