import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("@/lib/vault/api.client", () => ({ signOutWithVaultCleanup: vi.fn() }))

import { UserNav } from "@/components/dashboard/user-nav"

afterEach(cleanup)

it("names the account menu button by its purpose, not by the user", () => {
    render(<UserNav user={{ name: "Ada", email: "ada@example.com" }} />)
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe("Account menu")
})
