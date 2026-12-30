/**
 *
 * The team page as a whole: a failed payment has to lead to the billing portal,
 * a dropped connection has to be reported, nothing may carry over from one team
 * to the next, and replacing a lost team key has to be said out loud.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { redirect } from "next/navigation"
import type { ComponentProps } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    activeOrg: vi.fn(),
    refetch: vi.fn(),
    useVault: vi.fn(),
    getFullOrganization: vi.fn(),
    inviteMember: vi.fn(),
    removeMember: vi.fn(),
    cancelInvitation: vi.fn(),
    leave: vi.fn(),
    update: vi.fn(),
    setActive: vi.fn(),
    push: vi.fn(),
    createOrgPortalSession: vi.fn(),
    createTeamCheckoutSession: vi.fn(),
    setOrgEnforce2FA: vi.fn(),
    bootstrapOrgVault: vi.fn(),
    rotateOrgVaultKey: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("next/navigation", async () => ({
    ...(await vi.importActual<typeof import("next/navigation")>("next/navigation")),
    useRouter: () => ({ push: mocks.push, refresh: vi.fn() }),
}))
vi.mock("@/actions/org-settings", () => ({ setOrgEnforce2FA: mocks.setOrgEnforce2FA }))
vi.mock("@/actions/create-team-checkout", () => ({ createTeamCheckoutSession: mocks.createTeamCheckoutSession }))
vi.mock("@/actions/manage-org-billing", () => ({
    createOrgPortalSession: mocks.createOrgPortalSession,
    updateOrgSeats: vi.fn(),
}))
vi.mock("@/components/vault/vault-provider", () => ({ useOptionalVault: mocks.useVault }))
vi.mock("@/lib/vault/org-vault.client", () => ({
    bootstrapOrgVault: mocks.bootstrapOrgVault,
    rotateOrgVaultKey: mocks.rotateOrgVaultKey,
}))
vi.mock("@/lib/auth/client", () => ({
    authClient: {
        useActiveOrganization: () => ({ data: mocks.activeOrg(), isPending: false, refetch: mocks.refetch }),
        organization: {
            getFullOrganization: mocks.getFullOrganization,
            inviteMember: mocks.inviteMember,
            removeMember: mocks.removeMember,
            cancelInvitation: mocks.cancelInvitation,
            leave: mocks.leave,
            update: mocks.update,
            setActive: mocks.setActive,
        },
    },
}))

import { TeamManagement } from "@/components/dashboard/team/team-management"

const CONNECTION_ERROR = "Couldn't reach the server. Please try again."
const offline = () => Promise.reject(new TypeError("Failed to fetch"))

function team(id: string, name: string, myRole = "owner") {
    return {
        id,
        name,
        slug: id,
        members: [
            { id: "m1", userId: "me", role: myRole, user: { name: "Me", email: "me@acme.com", image: "" } },
            { id: "m2", userId: "u2", role: "member", user: { name: "Bo", email: "bo@acme.com", image: "" } },
        ],
        invitations: [
            {
                id: "inv-1",
                email: "new@acme.com",
                role: "member",
                status: "pending",
                expiresAt: new Date(Date.now() + 86_400_000),
            },
        ],
    }
}

const props: ComponentProps<typeof TeamManagement> = {
    currentUserId: "me",
    organizationId: "org-a",
    plan: { seats: 5, status: "active", currentPeriodEnd: null, cancelAtPeriodEnd: false },
    pastDue: null,
    seatLimit: 5,
    keyRotationRecommended: false,
    enforce2FA: false,
    keyGeneration: 1,
}
const pastDue: Partial<typeof props> = { plan: null, pastDue: { seats: 5 }, seatLimit: 1 }

async function click(name: string | RegExp) {
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name }))
    })
}

/** What Next.js rejects a server action call with when the action redirects. */
function redirected(): Promise<never> {
    try {
        redirect("https://billing.stripe.com/session")
    } catch (error) {
        return Promise.reject(error)
    }
}

beforeEach(() => {
    vi.resetAllMocks()
    mocks.activeOrg.mockReturnValue(team("org-a", "Acme"))
    mocks.useVault.mockReturnValue(null)
    mocks.getFullOrganization.mockResolvedValue({ data: null })
})

describe("rotating the team key", () => {
    it("says how many keys could not be re-encrypted", async () => {
        mocks.useVault.mockReturnValue({ status: "unlocked", getVaultKey: () => ({}) })
        mocks.bootstrapOrgVault.mockResolvedValue({ status: "ready" })
        mocks.rotateOrgVaultKey.mockResolvedValue({ members: 2, rekeyed: 5, unreadable: 1 })
        render(<TeamManagement {...props} keyRotationRecommended />)

        await click("Rotate now")
        await click("Rotate key…")
        await click("Rotate key")

        expect(mocks.toast.success).toHaveBeenCalledWith(expect.stringContaining("re-encrypted 5 resources"))
        expect(mocks.toast.warning).toHaveBeenCalledWith(expect.stringMatching(/^1 Drop or Form key could not be/))
    })
})

describe("a team whose payment failed", () => {
    it("lets the owner open the billing portal instead of offering a new subscription", async () => {
        mocks.createOrgPortalSession.mockImplementation(redirected)
        render(<TeamManagement {...props} {...pastDue} />)

        expect(screen.getByText("Payment failed")).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Subscribe" })).toBeNull()
        await click("Update payment method")

        expect(mocks.createOrgPortalSession).toHaveBeenCalledTimes(1)
        expect(mocks.toast.error).not.toHaveBeenCalled()
    })

    it("tells everyone else who has to fix it", () => {
        mocks.activeOrg.mockReturnValue(team("org-a", "Acme", "admin"))
        render(<TeamManagement {...props} {...pastDue} />)

        expect(screen.getByText(/Ask a team owner to update the payment method/)).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Update payment method" })).toBeNull()
    })
})

describe("a dropped connection", () => {
    it.each([
        ["removing a member", mocks.removeMember, "Remove member", "Remove"],
        ["canceling an invitation", mocks.cancelInvitation, "Cancel invitation", "Cancel invitation"],
    ])("is reported when %s", async (_action, request, trigger, confirm) => {
        request.mockImplementation(offline)
        render(<TeamManagement {...props} />)

        await click(trigger)
        await act(async () => {
            fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: confirm }))
        })

        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
    })

    it("is reported when inviting, and keeps the address", async () => {
        mocks.inviteMember.mockImplementation(offline)
        render(<TeamManagement {...props} />)
        const email = screen.getByRole<HTMLInputElement>("textbox", { name: "Email address to invite" })
        fireEvent.change(email, { target: { value: "x@acme.com" } })

        await click("Invite")

        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
        expect(email.value).toBe("x@acme.com")
    })

    it("is not reported for a change that went through before it", async () => {
        mocks.removeMember.mockResolvedValue({ error: null })
        mocks.getFullOrganization.mockImplementation(offline)
        render(<TeamManagement {...props} />)

        await click("Remove member")
        await act(async () => {
            fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove" }))
        })

        expect(mocks.toast.success).toHaveBeenCalledWith("Member removed")
        expect(mocks.toast.error).not.toHaveBeenCalled()
    })

    it("is reported when starting checkout, while the redirect to Stripe is not", async () => {
        mocks.createTeamCheckoutSession.mockImplementationOnce(redirected).mockImplementationOnce(offline)
        render(<TeamManagement {...props} plan={null} />)

        await click("Subscribe")
        expect(mocks.toast.error).not.toHaveBeenCalled()

        await click("Subscribe")
        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
    })

    it("is reported in the settings dialog", async () => {
        mocks.setOrgEnforce2FA.mockImplementation(offline)
        mocks.update.mockImplementation(offline)
        render(<TeamManagement {...props} />)
        await click("Settings")

        await click("Not required")
        expect(mocks.toast.error).toHaveBeenCalledTimes(1)

        fireEvent.change(screen.getByLabelText("Team name"), { target: { value: "Acme 2" } })
        await click("Save")
        expect(mocks.toast.error).toHaveBeenCalledTimes(2)
        expect(mocks.toast.error).toHaveBeenLastCalledWith(CONNECTION_ERROR)
    })

    it("doesn't hide that you left the team", async () => {
        mocks.activeOrg.mockReturnValue(team("org-a", "Acme", "member"))
        mocks.leave.mockResolvedValue({ error: null })
        mocks.setActive.mockImplementation(offline)
        render(<TeamManagement {...props} />)

        await click("Settings")
        await click("Leave team")
        await act(async () => {
            fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Leave team" }))
        })

        expect(mocks.toast.success).toHaveBeenCalledWith("You've left the team")
        expect(mocks.push).toHaveBeenCalledWith("/dashboard")
    })
})

describe("an invited person who joined meanwhile", () => {
    it("is looked for when the page is opened again in the same tab", () => {
        render(<TeamManagement {...props} />)
        expect(mocks.refetch).toHaveBeenCalledTimes(1)
    })

    it("needs no second request while the first one is running", () => {
        mocks.activeOrg.mockReturnValue(null)
        const { rerender } = render(<TeamManagement {...props} />)
        mocks.activeOrg.mockReturnValue(team("org-a", "Acme"))
        rerender(<TeamManagement {...props} />)

        expect(mocks.refetch).not.toHaveBeenCalled()
    })

    it("appears after canceling their invitation was refused", async () => {
        const joined = team("org-a", "Acme")
        joined.members.push({
            id: "m3",
            userId: "u3",
            role: "member",
            user: { name: "Cy", email: "new@acme.com", image: "" },
        })
        mocks.cancelInvitation.mockResolvedValue({ error: { message: "This invitation was already accepted." } })
        mocks.getFullOrganization.mockResolvedValue({ data: { ...joined, invitations: [] } })
        render(<TeamManagement {...props} />)

        await click("Cancel invitation")
        await act(async () => {
            fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel invitation" }))
        })

        expect(mocks.toast.error).toHaveBeenCalledWith("This invitation was already accepted.")
        expect(screen.getByText("Cy")).toBeTruthy()
        expect(screen.queryByText("Pending invitations")).toBeNull()
    })
})

describe("switching teams", () => {
    it("starts the settings from the new team's name and 2FA policy", async () => {
        // As on the page: the team id from the server is the key.
        const { rerender } = render(<TeamManagement key="org-a" {...props} />)
        const switched = { ...props, organizationId: "org-b", enforce2FA: true }

        // The server's answer can arrive before the client knows the new team...
        rerender(<TeamManagement key="org-b" {...switched} />)
        mocks.activeOrg.mockReturnValue(team("org-b", "Beta"))
        rerender(<TeamManagement key="org-b" {...switched} />)
        await click("Settings")

        expect(screen.getByLabelText<HTMLInputElement>("Team name").value).toBe("Beta")
        expect(screen.getByRole("button", { name: "Required" })).toBeTruthy()
    })
})

describe("a team key nobody holds", () => {
    beforeEach(() => {
        mocks.useVault.mockReturnValue({ status: "unlocked", getVaultKey: () => ({}) })
        mocks.bootstrapOrgVault.mockResolvedValue({ status: "seeded", grantedCount: 0 })
    })

    it("says that the replacement can't open what the old key encrypted", async () => {
        render(<TeamManagement {...props} keyGeneration={3} />)

        await waitFor(() =>
            expect(mocks.toast.warning).toHaveBeenCalledWith(expect.stringContaining("stay unreadable"), {
                duration: Infinity,
            }),
        )
    })

    it("stays quiet about the first key of a new team", async () => {
        await act(async () => {
            render(<TeamManagement {...props} keyGeneration={0} />)
        })

        expect(mocks.bootstrapOrgVault).toHaveBeenCalledTimes(1)
        expect(mocks.toast.warning).not.toHaveBeenCalled()
    })

    it("waits until the server's key generation belongs to the shown team", async () => {
        // Creating a team while another one's page is open: the props are still the old team's.
        mocks.activeOrg.mockReturnValue(team("org-new", "New"))
        await act(async () => {
            render(<TeamManagement {...props} keyGeneration={3} />)
        })

        expect(mocks.bootstrapOrgVault).not.toHaveBeenCalled()
    })
})
