/**
 * Server actions receive arbitrary JSON from the client. An id that is not a
 * plain token (for example a Prisma filter object) must be refused before it
 * reaches a service, where `deleteMany({ where: { id } })` would read it as a
 * filter matching many rows.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { getSession, getAuthUserState, deleteAlias, deleteRecipient, deleteApiKey } = vi.hoisted(() => ({
    getSession: vi.fn(),
    getAuthUserState: vi.fn(),
    deleteAlias: vi.fn(),
    deleteRecipient: vi.fn(),
    deleteApiKey: vi.fn(),
}))

vi.mock("@/lib/auth/session", () => ({ getSession }))
vi.mock("@/lib/data/auth", () => ({ getAuthUserState }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/infra/rate-limit", () => ({ rateLimit: vi.fn().mockResolvedValue(null) }))
vi.mock("@/lib/services/alias", () => ({ AliasService: { deleteAlias } }))
vi.mock("@/lib/services/recipient", () => ({ RecipientService: { deleteRecipient } }))
vi.mock("@/lib/services/api-key", () => ({ ApiKeyService: { delete: deleteApiKey } }))

import { deleteAliasAction } from "@/actions/alias"
import { deleteApiKeyAction } from "@/actions/api-key"
import { deleteRecipientAction } from "@/actions/recipient"

const filter = { not: "nonexistent" } as unknown as string

beforeEach(() => {
    getSession.mockResolvedValue({ user: { id: "user-1" }, twoFactorVerified: true })
    getAuthUserState.mockResolvedValue({ id: "user-1", banned: false })
})

describe("id validation at the action boundary", () => {
    it.each([
        ["deleteAliasAction", deleteAliasAction, deleteAlias],
        ["deleteRecipientAction", deleteRecipientAction, deleteRecipient],
        ["deleteApiKeyAction", deleteApiKeyAction, deleteApiKey],
    ])("%s refuses a filter object as an id", async (_name, action, service) => {
        await expect(action(filter)).resolves.toEqual({ error: "Invalid id" })
        expect(service).not.toHaveBeenCalled()
    })

    it("passes a well-formed id through", async () => {
        await expect(deleteAliasAction("cmau000000000000000000001")).resolves.toMatchObject({ success: true })
        expect(deleteAlias).toHaveBeenCalledWith(
            expect.objectContaining({ userId: "user-1" }),
            "cmau000000000000000000001",
        )
    })
})
