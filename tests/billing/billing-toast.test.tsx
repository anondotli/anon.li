import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    params: new URLSearchParams(),
    replace: vi.fn(),
    refresh: vi.fn(),
    checkoutCompleted: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

vi.mock("next/navigation", () => ({
    useSearchParams: () => mocks.params,
    useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
}))
vi.mock("@/lib/analytics/events", () => ({ analytics: { checkoutCompleted: mocks.checkoutCompleted } }))
vi.mock("sonner", () => ({ toast: mocks.toast }))

import { BillingToast } from "@/app/(dashboard)/dashboard/billing/billing-toast"
import { CHECKOUT_MAX_POLLS, CHECKOUT_POLL_INTERVAL_MS } from "@/hooks/use-checkout-return"

const poll = (times: number) => act(() => void vi.advanceTimersByTime(CHECKOUT_POLL_INTERVAL_MS * times))

describe("BillingToast", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.useFakeTimers()
    })

    afterEach(() => {
        cleanup()
        vi.useRealTimers()
    })

    it.each([
        ["success=true", "card"],
        ["crypto-success=true", "crypto"],
    ])("does not announce the plan for ?%s until the server reports it", (query, method) => {
        mocks.params = new URLSearchParams(query)
        const { rerender } = render(<BillingToast subscribed={false} />)

        expect(screen.getByRole("status").textContent).toContain("Your plan is activating")
        expect(mocks.toast.success).not.toHaveBeenCalled()
        poll(2)
        expect(mocks.refresh).toHaveBeenCalledTimes(2)

        rerender(<BillingToast subscribed />)
        expect(mocks.toast.success).toHaveBeenCalledOnce()
        expect(screen.queryByRole("status")).toBeNull()
        poll(3)
        expect(mocks.refresh).toHaveBeenCalledTimes(2)

        expect(mocks.checkoutCompleted).toHaveBeenCalledOnce()
        expect(mocks.checkoutCompleted).toHaveBeenCalledWith(method)
        expect(mocks.replace).toHaveBeenCalledWith("/dashboard/billing")
    })

    it("stops waiting after the last re-read and says not to pay again", () => {
        mocks.params = new URLSearchParams("success=true")
        render(<BillingToast subscribed={false} />)
        poll(CHECKOUT_MAX_POLLS + 1)

        expect(mocks.refresh).toHaveBeenCalledTimes(CHECKOUT_MAX_POLLS)
        expect(mocks.toast.info).toHaveBeenCalledWith(expect.any(String), {
            description: expect.stringContaining("don't need to pay again"),
        })
        expect(screen.queryByRole("status")).toBeNull()
    })

    it("reports a canceled checkout without counting it as completed", () => {
        mocks.params = new URLSearchParams("canceled=true")
        render(<BillingToast subscribed={false} />)

        expect(mocks.toast.error).toHaveBeenCalledWith("Checkout canceled", expect.any(Object))
        expect(mocks.checkoutCompleted).not.toHaveBeenCalled()
        expect(screen.queryByRole("status")).toBeNull()
    })
})
