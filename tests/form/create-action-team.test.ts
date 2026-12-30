/** A form's private key is wrapped in the browser, for the team that browser tab shows. */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), createForm: vi.fn(), assertVaultIdentity: vi.fn() }))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({ getSession: mocks.getSession }))
vi.mock("@/lib/infra/rate-limit", () => ({ rateLimit: async () => null, rateLimiters: {} }))
vi.mock("@/lib/data/auth", () => ({
    getAuthUserState: async () => ({ id: "user-1", banned: false }),
    getOrganizationSuspension: async () => ({ suspended: false }),
}))
vi.mock("@/lib/data/user", () => ({ getUserUploadBanFlags: async () => ({ banned: false }) }))
vi.mock("@/lib/services/form/service", () => ({ FormService: { createForm: mocks.createForm } }))
vi.mock("@/lib/vault/identity", () => ({
    assertVaultIdentity: mocks.assertVaultIdentity,
    requireVaultIdentity: vi.fn(),
}))
vi.mock("@/lib/prisma", () => ({ prisma: {} }))

import { createFormAction } from "@/actions/form"

const form = {
    title: "Intake",
    schema: {
        version: 1 as const,
        title: "Intake",
        fields: [{ id: "name", type: "short_text" as const, label: "Name", required: false }],
    },
    publicKey: "A".repeat(87),
    wrappedPrivateKey: "x".repeat(64),
    vaultId: "cmau000000000000000000001",
    vaultGeneration: 1,
}
const teamKey = (orgKeyOrganizationId: string) => ({ orgKeyGeneration: 1, orgKeyOrganizationId })
const activeTeam = (id: string | null) =>
    mocks.getSession.mockResolvedValue({
        user: { id: "user-1" },
        activeOrganizationId: id,
        activeOrgRole: id && "member",
    })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.createForm.mockResolvedValue({ id: "form-1" })
})

describe("createFormAction", () => {
    it.each([
        ["another team's key at the same generation", "org-b", teamKey("org-a")],
        ["a personal vault while a team is active", "org-b", {}],
        ["a team's key while no team is active", null, teamKey("org-a")],
    ])("refuses a form wrapped to %s", async (_name, active, claimed) => {
        activeTeam(active)

        await expect(createFormAction({ ...form, ...claimed })).resolves.toMatchObject({
            error: "Your active team changed. Reload and try again.",
            code: "CONFLICT",
        })
        expect(mocks.createForm).not.toHaveBeenCalled()
    })

    it("creates a form wrapped to the active team's key", async () => {
        activeTeam("org-b")

        await expect(createFormAction({ ...form, ...teamKey("org-b") })).resolves.toEqual({ formId: "form-1" })
        expect(mocks.createForm.mock.calls[0]![1]).toMatchObject({ orgKeyGeneration: 1 })
        expect(mocks.createForm.mock.calls[0]![1]).not.toHaveProperty("orgKeyOrganizationId")
    })

    it("creates a personal form", async () => {
        activeTeam(null)

        await expect(createFormAction(form)).resolves.toEqual({ formId: "form-1" })
        expect(mocks.assertVaultIdentity).toHaveBeenCalledWith("user-1", form.vaultId, 1)
    })
})
