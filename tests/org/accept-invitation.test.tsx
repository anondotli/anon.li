import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    toast: { success: vi.fn(), error: vi.fn() },
    acceptInvitation: vi.fn(),
    rejectInvitation: vi.fn(),
    setActive: vi.fn(),
    push: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: vi.fn() }) }))
vi.mock("@/lib/auth/client", () => ({
    authClient: {
        organization: {
            getInvitation: async () => ({ data: { organizationName: "Acme", role: "member" }, error: null }),
            acceptInvitation: mocks.acceptInvitation,
            rejectInvitation: mocks.rejectInvitation,
            setActive: mocks.setActive,
        },
    },
}))

import { AcceptInvitationClient } from "@/components/organization/accept-invitation-client"

const offline = () => Promise.reject(new TypeError("Failed to fetch"))

async function click(name: string) {
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name }))
    })
}

beforeEach(async () => {
    vi.clearAllMocks()
    await act(async () => {
        render(<AcceptInvitationClient invitationId="inv_1" />)
    })
})

describe("answering an invitation on a bad connection", () => {
    it.each([
        ["Accept", mocks.acceptInvitation],
        ["Decline", mocks.rejectInvitation],
    ])("%s reports the failure and can be pressed again", async (button, request) => {
        request.mockImplementationOnce(offline)

        await click(button)

        expect(screen.getByRole("alert").textContent).toBe("Couldn't reach the server. Please try again.")
        expect(screen.getByRole<HTMLButtonElement>("button", { name: button }).disabled).toBe(false)
        expect(mocks.push).not.toHaveBeenCalled()
    })

    it("opens the team once the invitation is accepted, even if the switch to it fails", async () => {
        mocks.acceptInvitation.mockResolvedValueOnce({ data: { invitation: { organizationId: "org-1" } }, error: null })
        mocks.setActive.mockImplementationOnce(offline)

        await click("Accept")

        expect(mocks.toast.success).toHaveBeenCalledWith("You've joined the team")
        expect(mocks.push).toHaveBeenCalledWith("/dashboard/team")
    })
})
