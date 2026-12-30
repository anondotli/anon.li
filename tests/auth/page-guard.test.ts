/**
 * Next.js renders only the segments a client says it lacks, so a request can
 * skip a layout and still get the page below it. Every dashboard and admin page
 * therefore has to check access itself.
 */
import { globSync, readFileSync } from "node:fs"

import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    getSession: vi.fn(),
    getAdminAccessUser: vi.fn(),
    getAdminUsers: vi.fn(),
}))

vi.mock("next/navigation", () => ({
    redirect: (url: string) => {
        throw new Error(`REDIRECT:${url}`)
    },
    notFound: () => {
        throw new Error("NOT_FOUND")
    },
}))
vi.mock("next/headers", () => ({
    headers: async () => new Headers({ "x-pathname": "/dashboard/alias/recipients" }),
}))
vi.mock("@/lib/auth/session", () => ({ getSession: mocks.getSession, scopeFromSession: vi.fn() }))
vi.mock("@/lib/data/admin/users", () => ({
    getAdminAccessUser: mocks.getAdminAccessUser,
    getAdminUsers: mocks.getAdminUsers,
}))
vi.mock("@/components/admin/user-table", () => ({ UserTable: () => null }))

import UsersPage from "@/app/(admin)/admin/users/page"
import { requireAdminPage, requireDashboardSession, requireWorkspaceSession } from "@/lib/auth/page-guard"

const session = (twoFactorEnabled: boolean, twoFactorVerified: boolean, activeOrgEnforce2FA = false) => ({
    user: { id: "u1", twoFactorEnabled },
    twoFactorVerified,
    activeOrgEnforce2FA,
})
const usersPage = () => UsersPage({ searchParams: Promise.resolve({}) })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAdminUsers.mockResolvedValue({ users: [], total: 0, page: 1, totalPages: 0 })
    mocks.getAdminAccessUser.mockResolvedValue({ isAdmin: true, banned: false })
})

describe("every page checks access before it reads anything", () => {
    // The first statement of the default export has to be the guard.
    const firstStatement = (source: string) =>
        source.match(/export default (?:async )?function \w+\([\s\S]*?\)\s*\{\s*([^\n]+)/)?.[1]

    it.each(globSync("app/(admin)/**/page.tsx"))("%s", (file) => {
        expect(firstStatement(readFileSync(file, "utf8"))).toBe("await requireAdminPage()")
    })

    // Account pages show no team resources. A member without the 2FA their team
    // requires still needs them: to enroll (settings) or to leave (team).
    const accountPages = ["billing", "billing/crypto-success", "settings", "team", "usage"]
    const pagePath = (page: string) => `app/(dashboard)/dashboard/${page}/page.tsx`

    it.each(accountPages)("%s stays open to a member locked out of the team", (page) => {
        expect(firstStatement(readFileSync(pagePath(page), "utf8"))).toMatch(
            /^(const session = )?await requireDashboardSession\(\)$/,
        )
    })

    // /dashboard itself only redirects.
    const otherPages = ["app/(dashboard)/dashboard/page.tsx", ...accountPages.map(pagePath)]
    it.each(globSync("app/(dashboard)/**/page.tsx").filter((file) => !otherPages.includes(file)))("%s", (file) => {
        expect(firstStatement(readFileSync(file, "utf8"))).toBe("const session = await requireWorkspaceSession()")
    })

    it("finds the pages", () => {
        expect(globSync("app/(admin)/**/page.tsx").length).toBeGreaterThan(20)
        expect(globSync("app/(dashboard)/**/page.tsx").length).toBeGreaterThan(10)
    })
})

describe("requireAdminPage", () => {
    it.each([
        ["no session", null, { isAdmin: true, banned: false }],
        ["a user who is not an admin", session(true, true), { isAdmin: false, banned: false }],
        ["a banned admin", session(true, true), { isAdmin: true, banned: true }],
        ["a deleted user", session(true, true), null],
        ["an admin who still owes 2FA", session(true, false), { isAdmin: true, banned: false }],
    ])("hides an admin page from %s and reads nothing", async (_name, current, user) => {
        mocks.getSession.mockResolvedValue(current)
        mocks.getAdminAccessUser.mockResolvedValue(user)

        await expect(usersPage()).rejects.toThrow("NOT_FOUND")
        expect(mocks.getAdminUsers).not.toHaveBeenCalled()
    })

    it("sends an admin without 2FA to enroll", async () => {
        mocks.getSession.mockResolvedValue(session(false, false))
        await expect(requireAdminPage()).rejects.toThrow("REDIRECT:/dashboard/settings?required=admin-2fa#two-factor")
    })

    it("renders for an admin past 2FA", async () => {
        mocks.getSession.mockResolvedValue(session(true, true))
        await expect(usersPage()).resolves.toBeTruthy()
        expect(mocks.getAdminUsers).toHaveBeenCalledOnce()
    })
})

describe("requireDashboardSession", () => {
    const callback = encodeURIComponent("/dashboard/alias/recipients")

    it("sends a signed-out visitor to login, keeping the destination", async () => {
        mocks.getSession.mockResolvedValue(null)
        await expect(requireDashboardSession()).rejects.toThrow(`REDIRECT:/login?callbackUrl=${callback}`)
    })

    it("sends a session that still owes 2FA to /2fa, keeping the destination", async () => {
        mocks.getSession.mockResolvedValue(session(true, false))
        await expect(requireDashboardSession()).rejects.toThrow(`REDIRECT:/2fa?callbackUrl=${callback}`)
    })

    it.each([
        ["without 2FA", session(false, false)],
        ["past 2FA", session(true, true)],
    ])("returns a session %s", async (_name, current) => {
        mocks.getSession.mockResolvedValue(current)
        await expect(requireDashboardSession()).resolves.toBe(current)
    })
})

describe("requireWorkspaceSession", () => {
    it("sends a member without the 2FA their team requires to the settings", async () => {
        mocks.getSession.mockResolvedValue(session(false, false, true))
        await expect(requireWorkspaceSession()).rejects.toThrow("REDIRECT:/dashboard/settings")
        // The settings use this guard, so they must let the same session in.
        await expect(requireDashboardSession()).resolves.toBeTruthy()
    })

    it("sends a session that still owes 2FA to /2fa first", async () => {
        mocks.getSession.mockResolvedValue(session(true, false, true))
        await expect(requireWorkspaceSession()).rejects.toThrow("REDIRECT:/2fa?")
    })

    it.each([
        ["with 2FA in a team that requires it", session(true, true, true)],
        ["without 2FA in a team or workspace that doesn't", session(false, false)],
    ])("returns a session %s", async (_name, current) => {
        mocks.getSession.mockResolvedValue(current)
        await expect(requireWorkspaceSession()).resolves.toBe(current)
    })
})
