/** Changing plan through the Stripe portal is for card subscriptions only. */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    billingState: vi.fn(),
    plan: vi.fn(),
    personalSub: vi.fn(),
    portalCreate: vi.fn(),
    retrieve: vi.fn(),
    redirect: vi.fn(),
}))

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }))
vi.mock("@/lib/api/safe-action", () => ({
    runSecureAction: async (_opts: unknown, cb: (data: undefined, userId: string) => Promise<string>) => {
        try {
            return { data: await cb(undefined, "user-1") }
        } catch (error) {
            return { error: (error as Error).message }
        }
    },
}))
vi.mock("@/lib/data/user", () => ({ getUserBillingState: mocks.billingState }))
vi.mock("@/lib/data/subscription", () => ({ getPersonalStripeSubscription: mocks.personalSub }))
vi.mock("@/lib/billing/subscription", () => ({ getUserSubscriptionPlan: mocks.plan }))
vi.mock("@/lib/billing/stripe", () => ({
    stripe: {
        billingPortal: { sessions: { create: mocks.portalCreate } },
        subscriptions: { retrieve: mocks.retrieve },
    },
}))
vi.mock("@/lib/billing/stripe-prices", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/billing/stripe-prices")>()),
    getStripePriceId: () => "price_target",
}))

import { createSubscriptionChangeSession } from "@/actions/create-portal-session"

const change = () => createSubscriptionChangeSession({ product: "bundle", tier: "pro", frequency: "yearly" })

describe("createSubscriptionChangeSession", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.billingState.mockResolvedValue({ email: "u@example.com", stripeCustomerId: "cus_1" })
        mocks.plan.mockResolvedValue({ provider: "stripe" })
        mocks.personalSub.mockResolvedValue({ providerSubscriptionId: "sub_1" })
        mocks.retrieve.mockResolvedValue({ id: "sub_1", items: { data: [{ id: "item_1" }] } })
        mocks.portalCreate.mockResolvedValue({ url: "https://portal.example/x" })
    })

    it("opens the portal's change flow for a card subscriber", async () => {
        await change()

        expect(mocks.portalCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                flow_data: expect.objectContaining({ type: "subscription_update_confirm" }),
            }),
        )
        expect(mocks.redirect).toHaveBeenCalledWith("https://portal.example/x")
    })

    it.each([
        ["never paid by card", null],
        ["was a card customer before", "cus_1"],
    ])("refers a crypto payer who %s to support instead of an empty portal", async (_name, stripeCustomerId) => {
        mocks.billingState.mockResolvedValue({ email: "u@example.com", stripeCustomerId })
        mocks.plan.mockResolvedValue({ provider: "crypto" })

        const result = await change()

        expect(result).toMatchObject({ status: "error", message: expect.stringContaining("hi@anon.li") })
        expect(mocks.portalCreate).not.toHaveBeenCalled()
        expect(mocks.redirect).not.toHaveBeenCalled()
    })
})
