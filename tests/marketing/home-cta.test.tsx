import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { useSession } = vi.hoisted(() => ({ useSession: vi.fn() }))
vi.mock("@/lib/auth/client", () => ({ authClient: { useSession } }))
vi.mock("@/components/auth", () => ({ AuthDialog: () => null }))

import AliasLandingPage from "@/app/(marketing)/alias/page"

describe("alias landing page call to action", () => {
    beforeEach(() => {
        useSession.mockReset()
    })

    // The page is prerendered, so it can't read the session on the server.
    it("invites signed-out visitors to start", () => {
        useSession.mockReturnValue({ data: null, isPending: true })
        render(<AliasLandingPage />)

        expect(screen.getByRole("button", { name: "Start for Free" })).toBeTruthy()
        expect(screen.getByRole("button", { name: "Get Started for Free" })).toBeTruthy()
        expect(screen.queryByRole("link", { name: "Go to Dashboard" })).toBeNull()
    })

    it("sends signed-in visitors to the dashboard", () => {
        useSession.mockReturnValue({ data: { user: { id: "user-1" } }, isPending: false })
        render(<AliasLandingPage />)

        const links = screen.getAllByRole("link", { name: "Go to Dashboard" })
        expect(links.map((link) => link.getAttribute("href"))).toEqual(["/dashboard/alias", "/dashboard/alias"])
    })
})
