/**
 *
 * Team API keys require a paid team. The REST create route enforces this with
 * `organizationAccess: "subscribed"`; the dashboard server action reaches the
 * same service without that policy, so the service itself must enforce it.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { apiKeyCreate, getUserById, isOrgSubscribed } = vi.hoisted(() => ({
    apiKeyCreate: vi.fn(),
    getUserById: vi.fn(),
    isOrgSubscribed: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({ prisma: { apiKey: { create: apiKeyCreate } } }))
vi.mock("@/lib/data/api-key", () => ({ getApiKeyById: vi.fn() }))
vi.mock("@/lib/data/user", () => ({ getUserById }))
vi.mock("@/lib/data/auth", () => ({ isOrgSubscribed }))

import { orgScope, personalScope } from "@/lib/auth/ownership"
import { ApiError } from "@/lib/errors"
import { ApiKeyService } from "@/lib/services/api-key"

beforeEach(() => {
    vi.clearAllMocks()
    getUserById.mockResolvedValue({ id: "u1", subscriptions: [] })
    apiKeyCreate.mockImplementation(async ({ data }: { data: { label: string } }) => ({
        id: "key_1",
        keyPrefix: "ak_12345678",
        label: data.label,
        createdAt: new Date(),
        expiresAt: null,
    }))
})

describe("ApiKeyService.create — paid-team gate", () => {
    it("rejects a team key while the team has no active subscription", async () => {
        isOrgSubscribed.mockResolvedValue(false)

        const error = await ApiKeyService.create(orgScope("u1", "org_1", "owner"), "CI").catch((e: unknown) => e)

        expect(error).toBeInstanceOf(ApiError)
        expect((error as ApiError).statusCode).toBe(402)
        expect(isOrgSubscribed).toHaveBeenCalledWith("org_1")
        expect(apiKeyCreate).not.toHaveBeenCalled()
    })

    it("creates a team-owned key for a subscribed team", async () => {
        isOrgSubscribed.mockResolvedValue(true)

        const key = await ApiKeyService.create(orgScope("u1", "org_1", "member"), "CI")

        expect(key).toMatch(/^ak_/)
        expect(apiKeyCreate).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ userId: "u1", organizationId: "org_1" }) }),
        )
    })

    it("never consults team billing for a personal key", async () => {
        await ApiKeyService.create(personalScope("u1"), "Laptop")

        expect(isOrgSubscribed).not.toHaveBeenCalled()
        expect(apiKeyCreate).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ organizationId: null }) }),
        )
    })
})
