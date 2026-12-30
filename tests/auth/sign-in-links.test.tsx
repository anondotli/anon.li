/**
 *
 * Someone who follows a team invitation (or an app's authorization request)
 * without an account goes /login -> /register. Where they were heading has to
 * survive that step, and a failed sign-in has to say what went wrong.
 */
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ search: "", loginForm: vi.fn() }))

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.search) }))
vi.mock("@/components/auth", () => ({
    LoginForm: (props: { callbackUrl?: string; initialError?: string | null }) => {
        mocks.loginForm(props)
        return <p>{props.initialError}</p>
    },
}))

import { LoginPageContent } from "@/app/(auth)/login/login-content"
import { RegisterPageContent } from "@/app/(auth)/register/register-content"

const invitation = "/accept-invitation/inv_1"
const lastProps = () => mocks.loginForm.mock.lastCall?.[0]
const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href")

beforeEach(() => {
    vi.clearAllMocks()
    mocks.search = ""
})

describe("links between login and register", () => {
    it("carries an invitation from the login page through sign-up", () => {
        mocks.search = `callbackUrl=${encodeURIComponent(invitation)}`
        render(<LoginPageContent />)
        const registerUrl = new URL(href("Sign up")!, "https://anon.li")

        expect(registerUrl.pathname).toBe("/register")
        expect(registerUrl.searchParams.get("callbackUrl")).toBe(invitation)

        mocks.search = registerUrl.search
        render(<RegisterPageContent />)
        expect(lastProps()).toMatchObject({ mode: "register", callbackUrl: invitation })
        expect(href("Sign in")).toBe(`/login?callbackUrl=${encodeURIComponent(invitation)}`)
    })

    it("keeps the query of an authorization request intact", () => {
        const consent = "/oauth/consent?client_id=app&scope=openid+email&sig=a%2Bb"
        mocks.search = new URLSearchParams({ callbackUrl: consent }).toString()
        render(<LoginPageContent />)

        const registerUrl = new URL(href("Sign up")!, "https://anon.li")
        expect(registerUrl.searchParams.get("callbackUrl")).toBe(consent)
    })

    it.each(["alias", "drop", "form"])("sends ?from=%s to its dashboard", (product) => {
        mocks.search = `from=${product}`
        render(<RegisterPageContent />)

        expect(lastProps()).toMatchObject({ callbackUrl: `/dashboard/${product}` })
        expect(href("Sign in")).toBe(`/login?from=${product}`)
    })

    it("adds nothing without a destination", () => {
        render(<LoginPageContent />)

        expect(lastProps().callbackUrl).toBeUndefined()
        expect(href("Sign up")).toBe("/register")
    })
})

describe("sign-in errors", () => {
    it("explains a used or expired magic link", () => {
        mocks.search = `callbackUrl=${encodeURIComponent(invitation)}&error=INVALID_TOKEN`
        render(<LoginPageContent />)

        expect(screen.getByText(/expired or was already used/)).toBeTruthy()
        // The next attempt must not carry the old error along.
        expect(href("Sign up")).not.toContain("error")
    })

    it("never shows an unknown code or the description", () => {
        mocks.search = "error=constructor&error_description=Call+this+number"
        const { container } = render(<LoginPageContent />)

        expect(screen.getByText("Sign-in didn't work. Please try again.")).toBeTruthy()
        expect(container.textContent).not.toContain("constructor")
        expect(container.textContent).not.toContain("Call this number")
    })

    it("shows nothing on a normal visit", () => {
        render(<LoginPageContent />)
        expect(lastProps().initialError).toBeNull()
    })
})
