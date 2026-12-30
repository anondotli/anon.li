/** Creating a team form wraps its private key to the team key, which another admin can rotate meanwhile. */
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    createFormAction: vi.fn(),
    getOrgVaultKeyHandle: vi.fn(),
    push: vi.fn(),
}))

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: vi.fn() }) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/actions/form", () => ({ createFormAction: mocks.createFormAction, updateFormAction: vi.fn() }))
vi.mock("@/lib/auth/client", () => ({ authClient: { useActiveOrganization: () => ({ data: { id: "org_1" } }) } }))
vi.mock("@/components/vault/vault-provider", () => ({
    useVault: () => ({
        status: "unlocked",
        vaultId: "vault_1",
        vaultGeneration: 1,
        getVaultKey: () => "personal-key",
        getOrgVaultKeyHandle: mocks.getOrgVaultKeyHandle,
    }),
}))
vi.mock("@/lib/crypto/asymmetric", () => ({
    generateKeypair: vi.fn(async () => ({ publicKey: "public", privateKey: "private" })),
}))
vi.mock("@/lib/vault/crypto", () => ({
    base64UrlToArrayBuffer: vi.fn(() => new ArrayBuffer(1)),
    wrapVaultPayload: vi.fn(async (_bytes: ArrayBuffer, key: unknown) => `wrapped with ${String(key)}`),
}))
vi.mock("@/components/upgrade/upgrade-required-dialog", () => ({ UpgradeRequiredDialog: () => null }))

import { FormBuilderPage } from "@/components/form/dashboard/builder-page"

async function createForm() {
    render(<FormBuilderPage mode="create" />)
    fireEvent.change(screen.getByLabelText(/form title/i), { target: { value: "Team form" } })
    fireEvent.click(screen.getAllByRole("button", { name: /create form/i })[0]!)
}

describe("creating a team form", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.getOrgVaultKeyHandle
            .mockResolvedValueOnce({ key: "old-team-key", generation: 1 })
            .mockResolvedValue({ key: "new-team-key", generation: 2 })
    })

    it("wraps the form key again when the team key was rotated elsewhere", async () => {
        mocks.createFormAction
            .mockResolvedValueOnce({ error: "Team encryption key changed", code: "ORG_KEY_GENERATION_MISMATCH" })
            .mockResolvedValue({ formId: "form_1" })

        await createForm()

        await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/dashboard/form/form_1"))
        expect(mocks.createFormAction).toHaveBeenCalledTimes(2)
        expect(mocks.createFormAction).toHaveBeenLastCalledWith(
            expect.objectContaining({
                wrappedPrivateKey: "wrapped with new-team-key",
                orgKeyGeneration: 2,
                orgKeyOrganizationId: "org_1",
            }),
        )
    })

    it.each([
        ["Your plan allows 3 forms.", "PLAN_LIMIT"],
        // A retry would wrap the key for the same, no longer active team.
        ["Your active team changed. Reload and try again.", "CONFLICT"],
    ])("does not retry other errors: %s", async (error, code) => {
        mocks.createFormAction.mockResolvedValue({ error, code })

        await createForm()

        await waitFor(() => expect(mocks.createFormAction).toHaveBeenCalled())
        expect(mocks.createFormAction).toHaveBeenCalledTimes(1)
        expect(mocks.push).not.toHaveBeenCalled()
    })
})
