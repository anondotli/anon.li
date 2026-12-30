/**
 * Which hourly or per-minute budget each vault route spends. What the dashboard
 * reads by itself on every page load must not use up the budget for unlocking,
 * and every route that can confirm a guessed password has to keep a strict one.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { rateLimit } = vi.hoisted(() => ({ rateLimit: vi.fn() }))

vi.mock("@/lib/infra/rate-limit", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/infra/rate-limit")>()),
    rateLimit,
}))
vi.mock("@/lib/auth/csrf", () => ({ validateCsrf: vi.fn() }))
vi.mock("@/lib/vault/server", () => ({
    getVaultSession: async () => ({ user: { id: "user-1" }, session: { id: "session-1" } }),
}))

import { POST as changePassword } from "@/app/api/vault/change-password/route"
import { GET as readIdentity, POST as publishIdentity } from "@/app/api/vault/identity/route"
import { GET as readCurrentVault } from "@/app/api/vault/migration-status/route"
import { GET as readMembers } from "@/app/api/vault/org-keys/members/route"
import { GET as readPending } from "@/app/api/vault/org-keys/pending/route"
import { GET as readRotation, POST as rotate } from "@/app/api/vault/org-keys/rekey/route"
import { GET as readOwnKey, POST as grantKey } from "@/app/api/vault/org-keys/route"
import { POST as seed } from "@/app/api/vault/org-keys/seed/route"
import { POST as setUp } from "@/app/api/vault/setup/route"
import { GET as readUnlockMaterial } from "@/app/api/vault/unlock/route"

beforeEach(() => {
    rateLimit.mockResolvedValue(new Response(null, { status: 429 }))
})

describe("vault route rate limits", () => {
    it.each([
        ["the current vault", readCurrentVault, "vaultAutoRead"],
        ["the own identity key", readIdentity, "vaultAutoRead"],
        ["the own team key", readOwnKey, "vaultAutoRead"],
        ["members waiting for the team key", readPending, "vaultAutoRead"],
        ["the unlock material", readUnlockMaterial, "vaultOps"],
        ["a password change", changePassword, "vaultOps"],
        ["the first vault password", setUp, "vaultSetup"],
        ["publishing an identity key", publishIdentity, "vaultOps"],
        ["granting a team key", grantKey, "vaultOps"],
        ["seeding a team key", seed, "vaultOps"],
        ["the members of a rotation", readMembers, "vaultOps"],
        ["the material of a rotation", readRotation, "vaultOps"],
        ["a rotation", rotate, "vaultOps"],
    ])("%s", async (_what, route, limiter) => {
        const response = await route(new Request("https://anon.li/api/vault"))

        expect(response.status).toBe(429)
        expect(rateLimit).toHaveBeenCalledExactlyOnceWith(limiter, "user-1")
    })
})
