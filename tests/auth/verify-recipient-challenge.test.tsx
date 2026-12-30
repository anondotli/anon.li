/**
 *
 * The challenge calls a server action inside a transition: a request that never
 * reaches the server must leave the page usable instead of replacing it.
 */
import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ verify: vi.fn() }))

vi.mock("@/actions/recipient-verification", () => ({ verifyRecipientByTokenAction: mocks.verify }))
vi.mock("@/components/ui/turnstile", () => ({
    Turnstile: ({ onVerify }: { onVerify: (token: string) => void }) => (
        <button type="button" onClick={() => onVerify("captcha-token")}>
            Complete captcha
        </button>
    ),
}))

import { VerifyRecipientChallenge } from "@/app/(auth)/verify-recipient/verify-recipient-challenge"

async function submit() {
    fireEvent.click(screen.getByRole("button", { name: "Verify Email" }))
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Complete captcha" }))
    })
}

beforeEach(() => vi.clearAllMocks())

describe("VerifyRecipientChallenge", () => {
    it("reports a dropped connection and can be tried again", async () => {
        mocks.verify.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        render(<VerifyRecipientChallenge token="t1" siteKey="key" />)

        await submit()
        expect(screen.getByRole("alert").textContent).toBe("Couldn't reach the server. Please try again.")

        mocks.verify.mockResolvedValueOnce({ status: "missing-token" })
        await submit()
        expect(mocks.verify).toHaveBeenCalledTimes(2)
        expect(screen.getByText("Invalid Link")).toBeTruthy()
    })
})
