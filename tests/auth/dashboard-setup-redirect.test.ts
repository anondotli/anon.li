/**
 *
 * A new account has no vault yet, so its first dashboard page sends it to
 * /setup. The page it asked for has to come along.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ headers: vi.fn(), hasVaultSecurity: vi.fn() }))

vi.mock("next/headers", () => ({ headers: mocks.headers }))
vi.mock("next/navigation", () => ({
    redirect: (url: string) => {
        throw new Error(`REDIRECT:${url}`)
    },
}))
vi.mock("@/lib/auth/page-guard", () => ({ requireDashboardSession: async () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/data/user", () => ({ getUserBanFlags: async () => ({ banned: false }) }))
vi.mock("@/lib/data/vault", () => ({ hasVaultSecurity: mocks.hasVaultSecurity }))
vi.mock("@/lib/billing/promotions", () => ({ getPromotionForUser: async () => null }))
vi.mock("@/lib/services/session", () => ({ revokeAllUserSessions: vi.fn() }))
vi.mock("@/components/dashboard", () => ({}))
vi.mock("@/components/dashboard/org-switcher", () => ({}))
vi.mock("@/components/drop/provider", () => ({}))
vi.mock("@/components/promotions/promo-bar", () => ({}))
vi.mock("@/components/referral/referral-claim", () => ({}))
vi.mock("@/components/shared/posthog-identify", () => ({}))
vi.mock("@/components/vault/vault-gate", () => ({}))
vi.mock("@/components/vault/vault-provider", () => ({}))

import DashboardLayout from "@/app/(dashboard)/dashboard/layout"

beforeEach(() => {
    mocks.hasVaultSecurity.mockResolvedValue(false)
})

describe("dashboard without a vault", () => {
    it("returns to the requested page after setup", async () => {
        mocks.headers.mockResolvedValue(new Headers({ "x-pathname": "/dashboard/drop?tab=links" }))

        await expect(DashboardLayout({ children: null })).rejects.toThrow(
            `REDIRECT:/setup?callbackUrl=${encodeURIComponent("/dashboard/drop?tab=links")}`,
        )
    })

    it("falls back to the default page for a path that is not allowed", async () => {
        mocks.headers.mockResolvedValue(new Headers({ "x-pathname": "//evil.example" }))

        await expect(DashboardLayout({ children: null })).rejects.toThrow(
            `REDIRECT:/setup?callbackUrl=${encodeURIComponent("/dashboard/alias")}`,
        )
    })
})
