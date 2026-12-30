/** The Forms page after switching between the personal workspace and a team. */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ scope: vi.fn(), listForms: vi.fn() }))

vi.mock("@/lib/auth/page-guard", () => ({ requireWorkspaceSession: vi.fn(async () => ({})) }))
vi.mock("@/lib/auth/session", () => ({ scopeFromSession: mocks.scope }))
vi.mock("@/lib/services/form/entitlements", () => ({
    getFormOwnerEntitlements: vi.fn(async () => ({
        subscribed: true,
        limits: { forms: 10, submissionsPerMonth: 100 },
        tiers: { form: "pro" },
    })),
}))
vi.mock("@/lib/services/form/service", () => ({
    FormService: { listForms: mocks.listForms, countCurrentMonthSubmissions: vi.fn(async () => 0) },
}))
vi.mock("@/components/dashboard/team/team-workspace-locked", () => ({ TeamWorkspaceLocked: () => null }))
vi.mock("@/actions/form", () => ({ toggleFormAction: vi.fn(), deleteFormAction: vi.fn() }))

import FormDashboardPage from "@/app/(dashboard)/dashboard/form/page"

afterEach(cleanup)

function form(id: string, title: string) {
    return {
        id,
        title,
        description: null,
        active: true,
        disabledByUser: false,
        takenDown: false,
        submissionsCount: 0,
        maxSubmissions: null,
        hideBranding: false,
        customKey: false,
        allowFileUploads: false,
        notifyOnSubmission: true,
        createdAt: new Date("2026-01-01"),
        updatedAt: new Date("2026-01-01"),
        closesAt: null,
    }
}

it("shows the team's forms after switching workspace on the same page", async () => {
    mocks.scope.mockReturnValue({ userId: "user_1", organizationId: null })
    mocks.listForms.mockResolvedValue({ forms: [form("personal0001", "My intake")], total: 1 })
    const { rerender } = render(await FormDashboardPage())
    expect(screen.getByText("My intake")).toBeTruthy()

    mocks.scope.mockReturnValue({ userId: "user_1", organizationId: "org_1" })
    mocks.listForms.mockResolvedValue({ forms: [form("team00000001", "Team intake")], total: 1 })
    rerender(await FormDashboardPage())

    expect(screen.getByText("Team intake")).toBeTruthy()
    expect(screen.queryByText("My intake")).toBeNull()
})
