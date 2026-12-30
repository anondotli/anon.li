import { render, screen } from "@testing-library/react"
import type { ReactElement } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    getTeamOverview: vi.fn(),
    getOrgAuditLogs: vi.fn(),
    getAuditUsers: vi.fn(),
    session: vi.fn(),
}))

vi.mock("@/lib/auth/page-guard", () => ({
    requireDashboardSession: async () => mocks.session(),
    requireWorkspaceSession: async () => mocks.session(),
}))
vi.mock("@/lib/data/organization", () => ({ getTeamOverview: mocks.getTeamOverview }))
vi.mock("@/lib/data/audit", () => ({ getOrgAuditLogs: mocks.getOrgAuditLogs, getAuditUsers: mocks.getAuditUsers }))
vi.mock("@/lib/org/seats", () => ({ FREE_TEAM_MEMBER_LIMIT: 1 }))
vi.mock("@/components/dashboard/team/team-checkout-return", () => ({
    TeamCheckoutReturn: ({ subscribed }: { subscribed: boolean }) => <p>subscribed: {String(subscribed)}</p>,
}))
vi.mock("@/components/dashboard/team/team-management", () => ({
    TeamManagement: (props: object) => <pre data-testid="team">{JSON.stringify(props)}</pre>,
}))

import TeamAuditPage from "@/app/(dashboard)/dashboard/team/audit/page"
import TeamPage from "@/app/(dashboard)/dashboard/team/page"

beforeEach(() => {
    mocks.session.mockReturnValue({ user: { id: "u1" }, activeOrganizationId: "org-1", activeOrgRole: "owner" })
    mocks.getAuditUsers.mockResolvedValue([])
})

describe("team page", () => {
    it("passes a failed payment on without counting it as a subscription", async () => {
        mocks.getTeamOverview.mockResolvedValue({
            subscription: null,
            pastDue: { seats: 4, currentPeriodEnd: null },
            organization: { orgKeyGeneration: 2, enforce2FA: false, keyRotationRecommendedAt: null },
        })
        render(await TeamPage())

        expect(screen.getByText("subscribed: false")).toBeTruthy()
        expect(JSON.parse(screen.getByTestId("team").textContent!)).toMatchObject({
            organizationId: "org-1",
            plan: null,
            pastDue: { seats: 4 },
            seatLimit: 1,
        })
    })

    it("starts the team section over for another team", async () => {
        const keyOf = async () => {
            const page = (await TeamPage()) as ReactElement<{ children: ReactElement[] }>
            return page.props.children.at(-1)?.key
        }
        mocks.getTeamOverview.mockResolvedValue({ subscription: null, pastDue: null, organization: null })

        const first = await keyOf()
        mocks.session.mockReturnValue({ user: { id: "u1" }, activeOrganizationId: "org-2" })

        expect(await keyOf()).not.toBe(first)
    })
})

describe("team audit log", () => {
    it("shows times in UTC and says so", async () => {
        mocks.getOrgAuditLogs.mockResolvedValue([
            {
                id: "a1",
                action: "org.member.remove",
                actorId: null,
                targetId: null,
                createdAt: new Date("2026-11-24T23:12:00Z"),
            },
        ])
        render(await TeamAuditPage())

        expect(screen.getByText("Nov 24, 2026, 11:12 PM UTC")).toBeTruthy()
    })

    it("tells members apart who share the placeholder name", async () => {
        const removed = { action: "org.member.remove", actorId: "u1", createdAt: new Date("2026-11-24T23:12:00Z") }
        mocks.getOrgAuditLogs.mockResolvedValue([
            { id: "a3", targetId: "u2", ...removed },
            { id: "a4", targetId: "u3", ...removed },
        ])
        mocks.getAuditUsers.mockResolvedValue([
            { id: "u1", name: null, email: "owner@acme.com" },
            { id: "u2", name: "anon.li user", email: "bob@acme.com" },
            { id: "u3", name: "anon.li user", email: "carol@acme.com" },
        ])
        render(await TeamAuditPage())

        expect(screen.getAllByRole("cell", { name: "owner@acme.com" })).toHaveLength(2)
        expect(screen.getByRole("cell", { name: "anon.li user (bob@acme.com)" })).toBeTruthy()
        expect(screen.getByRole("cell", { name: "anon.li user (carol@acme.com)" })).toBeTruthy()
    })

    it("names the invited address, because an invitation has no target user", async () => {
        mocks.getOrgAuditLogs.mockResolvedValue([
            {
                id: "a2",
                action: "org.invitation.send",
                actorId: "u1",
                targetId: null,
                metadata: JSON.stringify({ email: "new@acme.com", role: "member" }),
                createdAt: new Date("2026-11-24T23:12:00Z"),
            },
        ])
        render(await TeamAuditPage())

        expect(screen.getByRole("cell", { name: "new@acme.com" })).toBeTruthy()
    })
})
