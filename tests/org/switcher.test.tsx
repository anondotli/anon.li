import { act, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    create: vi.fn(),
    setActive: vi.fn(),
    push: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: vi.fn() }) }))
vi.mock("@/components/vault/vault-provider", () => ({ useOptionalVault: () => null }))
vi.mock("@/lib/vault/org-vault.client", () => ({ seedOrgVaultKey: vi.fn() }))
// Radix menus open on pointer events jsdom doesn't implement; show the items directly.
vi.mock("@/components/ui/dropdown-menu", () => ({
    DropdownMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
    DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
    DropdownMenuContent: ({ children }: { children: ReactNode }) => <>{children}</>,
    DropdownMenuSeparator: () => null,
    DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
        <button type="button" onClick={onClick}>
            {children}
        </button>
    ),
}))
vi.mock("@/lib/auth/client", () => ({
    authClient: {
        useListOrganizations: () => ({ data: [{ id: "org-1", name: "Acme" }] }),
        useActiveOrganization: () => ({ data: null, isPending: false }),
        organization: { create: mocks.create, setActive: mocks.setActive },
    },
}))

import { OrgSwitcher } from "@/components/dashboard/org-switcher"

const CONNECTION_ERROR = "Couldn't reach the server. Please try again."
const offline = () => Promise.reject(new TypeError("Failed to fetch"))

async function submitNewTeam() {
    fireEvent.click(screen.getByRole("button", { name: "Create team" }))
    fireEvent.change(screen.getByLabelText("Team name"), { target: { value: "Beta" } })
    await act(async () => {
        fireEvent.submit(screen.getByLabelText("Team name").closest("form")!)
    })
}

beforeEach(() => {
    vi.clearAllMocks()
    render(<OrgSwitcher />)
})

describe("OrgSwitcher on a bad connection", () => {
    it("reports a failed switch", async () => {
        mocks.setActive.mockImplementationOnce(offline)

        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Acme" }))
        })

        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
    })

    it("reports a failed team creation and keeps the dialog open", async () => {
        mocks.create.mockImplementationOnce(offline)

        await submitNewTeam()

        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
        expect(screen.getByLabelText<HTMLInputElement>("Team name").value).toBe("Beta")
    })

    it("treats the team as created when only the switch to it fails", async () => {
        mocks.create.mockResolvedValueOnce({ data: { id: "org-2" }, error: null })
        mocks.setActive.mockImplementationOnce(offline)

        await submitNewTeam()

        expect(mocks.toast.error).not.toHaveBeenCalled()
        expect(mocks.push).toHaveBeenCalledWith("/dashboard/team")
    })
})
