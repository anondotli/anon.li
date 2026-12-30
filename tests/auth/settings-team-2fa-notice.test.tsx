/** A member locked out by their team's 2FA rule lands on the settings and must see why. */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

const session = vi.hoisted(() => ({ current: {} as object }))

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("@/lib/auth/page-guard", () => ({ requireDashboardSession: async () => session.current }))
vi.mock("@/lib/auth/server", () => ({ auth: { api: { getSession: async () => null } } }))
vi.mock("@/lib/data/auth", () => ({ getActiveSessions: async () => [] }))
vi.mock("@/lib/data/connected-apps", () => ({ getConnectedApps: async () => [] }))
vi.mock("@/lib/data/user", () => ({ getUserRecord: async () => ({ name: null, email: "u@example.com" }) }))
vi.mock("@/lib/services/account-email", () => ({ getAccountEmailForwarding: async () => ({}) }))
vi.mock("@/lib/services/referral", () => ({ getReferralStats: async () => ({}), REFERRAL_REWARD_DAYS: 30 }))
vi.mock("@/components/vault/password-settings", () => ({ PasswordSettings: () => null }))
vi.mock("@/app/(dashboard)/dashboard/settings/connected-apps", () => ({ ConnectedApps: () => null }))
vi.mock("@/app/(dashboard)/dashboard/settings/data-export", () => ({ DataExportSection: () => null }))
vi.mock("@/app/(dashboard)/dashboard/settings/delete-account", () => ({ DeleteAccountSection: () => null }))
vi.mock("@/app/(dashboard)/dashboard/settings/invite-friends", () => ({ InviteFriends: () => null }))
vi.mock("@/app/(dashboard)/dashboard/settings/session-management", () => ({ SessionManagement: () => null }))
vi.mock("@/app/(dashboard)/dashboard/settings/settings-form", () => ({ SettingsForm: () => null }))
vi.mock("@/app/(dashboard)/dashboard/settings/two-factor-settings", () => ({ TwoFactorSettings: () => null }))

import SettingsPage from "@/app/(dashboard)/dashboard/settings/page"

afterEach(cleanup)

const notice = async (activeOrgEnforce2FA: boolean, twoFactorEnabled: boolean) => {
    session.current = { user: { id: "u1", twoFactorEnabled }, activeOrgEnforce2FA }
    render(await SettingsPage({ searchParams: Promise.resolve({}) }))
    return screen.queryByText("Your team requires two-factor authentication")
}

it("shows the notice while the active team locks the member out", async () => {
    expect(await notice(true, false)).toBeTruthy()
})

it.each([
    ["the member switched to another workspace", false, false],
    ["the member enabled 2FA", true, true],
])("hides it once %s", async (_name, activeOrgEnforce2FA, twoFactorEnabled) => {
    expect(await notice(activeOrgEnforce2FA, twoFactorEnabled)).toBeNull()
})
