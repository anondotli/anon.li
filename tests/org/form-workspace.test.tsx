/**
 * The "New response" email links to a form without saying which workspace it is
 * in. Somebody who can open the form there is offered to switch; everybody else
 * gets the same 404 as for a form that doesn't exist.
 */
import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    session: vi.fn(),
    getFormForOwner: vi.fn(),
    formFindFirst: vi.fn(),
    setActive: vi.fn(),
    refresh: vi.fn(),
    toastError: vi.fn(),
}))

vi.mock("next/navigation", () => ({
    notFound: () => {
        throw new Error("NOT_FOUND")
    },
    redirect: (url: string) => {
        throw new Error(`REDIRECT:${url}`)
    },
    useRouter: () => ({ refresh: mocks.refresh }),
}))
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }))
vi.mock("@/lib/prisma", () => ({ prisma: { form: { findFirst: mocks.formFindFirst } } }))
vi.mock("@/lib/data/admin/users", () => ({ getAdminAccessUser: vi.fn() }))
vi.mock("@/lib/auth/session", async () => {
    const { orgScope, personalScope } = await import("@/lib/auth/ownership")
    return {
        getSession: mocks.session,
        scopeFromSession: (s: { user: { id: string }; activeOrganizationId: string | null }) =>
            s.activeOrganizationId ? orgScope(s.user.id, s.activeOrganizationId, "admin") : personalScope(s.user.id),
    }
})
vi.mock("@/lib/services/form/entitlements", () => ({
    getFormOwnerEntitlements: async () => ({ limits: {}, tiers: { form: "business" }, subscribed: true }),
}))
vi.mock("@/lib/services/form/service", () => ({
    FormService: {
        getFormForOwner: mocks.getFormForOwner,
        listSubmissions: async () => ({ submissions: [] }),
        getSubmissionStats: async () => ({}),
    },
}))
vi.mock("@/lib/auth/client", () => ({ authClient: { organization: { setActive: mocks.setActive } } }))
vi.mock("@/components/form/dashboard/responses", () => ({ FormResponsesClient: () => <p>responses</p> }))
vi.mock("@/components/form/dashboard/builder-page", () => ({ FormBuilderPage: () => <p>builder</p> }))

import EditFormPage from "@/app/(dashboard)/dashboard/form/[id]/edit/page"
import FormDetailPage from "@/app/(dashboard)/dashboard/form/[id]/page"
import { NotFoundError } from "@/lib/errors"

const session = (activeOrganizationId: string | null, activeOrgEnforce2FA = false) => ({
    user: { id: "u1", twoFactorEnabled: false },
    twoFactorVerified: false,
    activeOrganizationId,
    activeOrgEnforce2FA,
})
const params = { params: Promise.resolve({ id: "form-1" }) }
const pages = [
    ["responses", FormDetailPage],
    ["builder", EditFormPage],
] as const

beforeEach(() => {
    mocks.session.mockResolvedValue(session(null))
    mocks.formFindFirst.mockResolvedValue({ organization: { id: "org-1", name: "Acme" } })
    mocks.setActive.mockResolvedValue({ error: null })
    mocks.getFormForOwner.mockRejectedValue(new NotFoundError())
})

describe.each(pages)("the %s page of a form in another workspace", (_name, Page) => {
    it("names the team and switches to it", async () => {
        render(await Page(params))

        expect(screen.getByText("This form belongs to Acme")).toBeTruthy()
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }))
        })
        expect(mocks.setActive).toHaveBeenCalledExactlyOnceWith({ organizationId: "org-1" })
        expect(mocks.refresh).toHaveBeenCalledTimes(1)
    })

    it("offers the personal workspace while a team is open", async () => {
        mocks.session.mockResolvedValue(session("org-2"))
        mocks.formFindFirst.mockResolvedValue({ organization: null })
        render(await Page(params))

        expect(screen.getByText("This form is in your personal workspace")).toBeTruthy()
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }))
        })
        expect(mocks.setActive).toHaveBeenCalledExactlyOnceWith({ organizationId: null })
    })

    it("stays a 404 for somebody who can't open the form anywhere", async () => {
        mocks.formFindFirst.mockResolvedValue(null)

        await expect(Page(params)).rejects.toThrow("NOT_FOUND")
        // Only the visitor's own forms and teams are asked for, and nothing deleted.
        expect(mocks.formFindFirst.mock.calls[0]![0].where).toEqual({
            id: "form-1",
            deletedAt: null,
            OR: [{ organizationId: null, userId: "u1" }, { organization: { members: { some: { userId: "u1" } } } }],
        })
    })

    it("still sends a member without the 2FA the team requires to the settings after switching", async () => {
        mocks.session.mockResolvedValue(session("org-1", true))

        await expect(Page(params)).rejects.toThrow("REDIRECT:/dashboard/settings")
        expect(mocks.getFormForOwner).not.toHaveBeenCalled()
    })
})

it("reports a switch that failed and leaves the page as it is", async () => {
    mocks.setActive.mockRejectedValue(new TypeError("Failed to fetch"))
    render(await FormDetailPage(params))

    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }))
    })

    expect(mocks.toastError).toHaveBeenCalledWith("Couldn't reach the server. Please try again.")
    expect(mocks.refresh).not.toHaveBeenCalled()
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Switch workspace" }).disabled).toBe(false)
})
