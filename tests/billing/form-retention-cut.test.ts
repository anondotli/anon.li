/** A Stripe plan change that shortens Form retention is recorded once, so its owner can be warned. */
import type Stripe from "stripe"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { prisma, getPlanFromPriceId } = vi.hoisted(() => ({
    prisma: {
        subscription: { findUnique: vi.fn(), upsert: vi.fn() },
        organization: { updateMany: vi.fn() },
        user: { updateMany: vi.fn() },
        auditLog: { create: vi.fn() },
    },
    getPlanFromPriceId: vi.fn(),
}))

vi.mock("@/lib/billing/stripe", () => ({ stripe: {} }))
vi.mock("@/lib/billing/stripe-prices", () => ({ getPlanFromPriceId }))
vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/services/audit", () => ({ audit: vi.fn() }))

import { upsertStripeSubscription } from "@/lib/services/billing/subscription-sync"

type Plan = { product: string; tier: string }

const stripeSubscription = {
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    cancel_at_period_end: false,
    metadata: {},
    items: { data: [{ price: { id: "price_1" }, quantity: 1 }] },
} as unknown as Stripe.Subscription

function sync(from: Plan | null, to: Plan) {
    prisma.subscription.findUnique.mockResolvedValue(from && { seats: 1, organizationId: null, ...from })
    getPlanFromPriceId.mockReturnValue(to)
    return upsertStripeSubscription("user_1", stripeSubscription)
}

beforeEach(() => {
    vi.clearAllMocks()
})

describe("plan changes that shorten Form retention", () => {
    it.each([
        ["Pro to Plus", { product: "form", tier: "pro" }, { product: "form", tier: "plus" }, 365, 90],
        ["Bundle Pro to Form Plus", { product: "bundle", tier: "pro" }, { product: "form", tier: "plus" }, 365, 90],
        ["a plan without Form", { product: "bundle", tier: "plus" }, { product: "alias", tier: "pro" }, 90, 30],
    ])("records %s", async (_name, from, to, previousDays, retentionDays) => {
        await sync(from, to)

        expect(prisma.auditLog.create).toHaveBeenCalledExactlyOnceWith({
            data: {
                action: "form.retention_cut",
                actorId: "system",
                targetId: "user_1",
                organizationId: null,
                metadata: JSON.stringify({ retentionDays, previousDays }),
            },
        })
    })

    it.each([
        ["a repeated event", { product: "form", tier: "plus" }, { product: "form", tier: "plus" }],
        ["an upgrade", { product: "form", tier: "plus" }, { product: "bundle", tier: "pro" }],
        ["a change that never covered Form", { product: "alias", tier: "pro" }, { product: "drop", tier: "plus" }],
        ["a new subscription", null, { product: "form", tier: "plus" }],
    ])("records nothing for %s", async (_name, from, to) => {
        await sync(from, to)

        expect(prisma.subscription.upsert).toHaveBeenCalled()
        expect(prisma.auditLog.create).not.toHaveBeenCalled()
    })

    it("keeps the previous plan on the row when the change cannot be recorded, so the retry sees it", async () => {
        prisma.auditLog.create.mockRejectedValueOnce(new Error("db down"))

        await expect(sync({ product: "form", tier: "pro" }, { product: "form", tier: "plus" })).rejects.toThrow(
            "db down",
        )
        expect(prisma.subscription.upsert).not.toHaveBeenCalled()
    })
})
