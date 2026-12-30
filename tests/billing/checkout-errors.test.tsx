/**
 * The checkout and portal actions redirect on success, which Next.js reports
 * to the caller as a rejected promise. That must stay silent, while a dropped
 * connection or a server failure must be reported.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { getRedirectError } from "next/dist/client/components/redirect"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    toastError: vi.fn(),
    createCheckoutSession: vi.fn(),
    createCryptoCheckout: vi.fn(),
    createPortalSession: vi.fn(),
    createSubscriptionChangeSession: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }))
vi.mock("@/actions/create-checkout-session", () => ({ createCheckoutSession: mocks.createCheckoutSession }))
vi.mock("@/actions/create-crypto-checkout", () => ({ createCryptoCheckout: mocks.createCryptoCheckout }))
vi.mock("@/actions/create-portal-session", () => ({
    createPortalSession: mocks.createPortalSession,
    createSubscriptionChangeSession: mocks.createSubscriptionChangeSession,
}))
vi.mock("@/lib/analytics/events", () => ({ analytics: { upgradeClicked: vi.fn() } }))
vi.mock("@/lib/logger", () => ({ createLogger: () => ({ error: vi.fn() }) }))

import { ManageSubscriptionButton } from "@/app/(dashboard)/dashboard/billing/manage-button"
import { PaymentMethodDialog } from "@/components/billing"
import { PricingAction } from "@/components/marketing/pricing/action"

const user = { id: "user-1" } as NonNullable<Parameters<typeof PricingAction>[0]["user"]>
const dialog = (props: Partial<Parameters<typeof PaymentMethodDialog>[0]> = {}) => (
    <PaymentMethodDialog open onOpenChange={() => {}} product="bundle" tier="plus" {...props} />
)
const click = (name: RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })))
const redirectError = () => getRedirectError("https://checkout.stripe.com/c/pay", "push")

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe.each([
    [
        "card checkout",
        mocks.createCheckoutSession,
        dialog(),
        /pay with card/i,
        "Couldn't start checkout. Please try again.",
    ],
    [
        "crypto checkout",
        mocks.createCryptoCheckout,
        dialog(),
        /pay with crypto/i,
        "Couldn't start checkout. Please try again.",
    ],
    [
        "billing portal",
        mocks.createPortalSession,
        <ManageSubscriptionButton key="manage" />,
        /manage subscription/i,
        "Couldn't open the billing portal. Please try again.",
    ],
    [
        "plan change",
        mocks.createSubscriptionChangeSession,
        <PricingAction key="change" user={user} planId="bundle_pro" currentPlanId="bundle_plus" />,
        /switch to pro/i,
        "Couldn't start the plan change. Please try again.",
    ],
])("%s", (_name, action, ui, button, message) => {
    it("stays silent when the action redirects", async () => {
        action.mockRejectedValueOnce(redirectError())
        render(ui)
        await click(button)

        expect(action).toHaveBeenCalledOnce()
        expect(mocks.toastError).not.toHaveBeenCalled()
    })

    it("reports a failed request", async () => {
        action.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        render(ui)
        await click(button)

        expect(mocks.toastError).toHaveBeenCalledWith(message)
    })
})

describe("payment methods while a crypto plan runs", () => {
    it.each([
        ["renew" as const, /added to the end of your current plan/],
        ["change" as const, /time left on your current plan is converted by price/],
    ])("offers only crypto to %s it, because the server refuses card checkout", (cryptoPlan, explanation) => {
        render(dialog({ cryptoPlan }))

        expect(screen.getByRole("button", { name: /pay with crypto/i })).toBeTruthy()
        expect(screen.queryByRole("button", { name: /pay with card/i })).toBeNull()
        expect(screen.getByText(explanation)).toBeTruthy()
    })
})
