/**
 *
 * "Skip to content" (app/layout.tsx) links to #main-content, so every layout
 * that doesn't have its own <main> has to provide one.
 */
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "u1" } }) }))
vi.mock("@/components/organization/accept-invitation-client", () => ({ AcceptInvitationClient: () => null }))

import AuthLayout from "@/app/(auth)/layout"
import AcceptInvitationPage from "@/app/accept-invitation/[id]/page"

describe("skip link target", () => {
    it("exists on sign-in pages", () => {
        render(<AuthLayout>content</AuthLayout>)
        expect(screen.getByRole("main").id).toBe("main-content")
    })

    it("exists on the invitation page", async () => {
        render(await AcceptInvitationPage({ params: Promise.resolve({ id: "inv_1" }) }))
        expect(screen.getByRole("main").id).toBe("main-content")
    })
})
