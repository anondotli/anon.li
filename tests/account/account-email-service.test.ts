import { beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => {
    const recipient = { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() }
    return {
        recipient,
        subscriptionFindMany: vi.fn(),
        redis: { set: vi.fn(), del: vi.fn(), getdel: vi.fn() },
        customersRetrieve: vi.fn(),
        customersUpdate: vi.fn(),
        sendNotice: vi.fn(),
        audit: vi.fn(),
        track: vi.fn(),
        getDefaultRecipient: vi.fn(),
        getRecipientByScopeAndEmail: vi.fn(),
    }
})

vi.mock("@/lib/prisma", () => {
    const prisma = {
        recipient: m.recipient,
        subscription: { findMany: m.subscriptionFindMany },
        $transaction: vi.fn(async (run: (tx: unknown) => unknown) => run(prisma)),
    }
    return { prisma }
})
vi.mock("@/lib/infra/redis", () => ({ getRedis: () => m.redis }))
vi.mock("@/lib/billing/stripe", () => ({
    stripe: { customers: { retrieve: m.customersRetrieve, update: m.customersUpdate } },
}))
vi.mock("@/lib/email/send", () => ({ sendEmailChangedNoticeEmail: m.sendNotice }))
vi.mock("@/lib/services/audit", () => ({ audit: m.audit }))
vi.mock("@/lib/analytics/posthog.server", () => ({ trackServerEvent: m.track }))
vi.mock("@/lib/data/recipient", () => ({
    getDefaultRecipient: m.getDefaultRecipient,
    getRecipientByScopeAndEmail: m.getRecipientByScopeAndEmail,
}))

import { finalizeEmailChange, getAccountEmailForwarding, rememberForwardingChoice } from "@/lib/services/account-email"

const change = { userId: "user-1", previousEmail: "old@example.com", newEmail: "new@example.com" }
const personal = { userId: "user-1", organizationId: null }

function recipientRow(overrides: Record<string, unknown> = {}) {
    return { id: "rcpt-old", email: "old@example.com", isDefault: true, verified: true, ...overrides }
}

beforeEach(() => {
    vi.clearAllMocks()
    m.redis.getdel.mockResolvedValue(null)
    m.recipient.findFirst.mockResolvedValue(null)
    m.subscriptionFindMany.mockResolvedValue([])
    m.sendNotice.mockResolvedValue({ success: true })
})

describe("rememberForwardingChoice", () => {
    it("stores the choice under a per-address key that never contains the address", async () => {
        await rememberForwardingChoice("user-1", " New@Example.com ", true)

        const [key, value, options] = m.redis.set.mock.calls[0]!
        expect(key).toMatch(/^email-change:forwarding:user-1:[a-f0-9]{64}$/)
        expect(key).not.toContain("example")
        expect(value).toBe("move")
        expect(options).toEqual({ ex: 3 * 60 * 60 })

        await rememberForwardingChoice("user-1", "new@example.com", false)
        expect(m.redis.del).toHaveBeenCalledWith(key)
    })

    it("propagates a Redis failure so no links go out for a choice that wasn't stored", async () => {
        m.redis.set.mockRejectedValue(new Error("redis down"))
        await expect(rememberForwardingChoice("user-1", "new@example.com", true)).rejects.toThrow("redis down")
    })
})

describe("finalizeEmailChange", () => {
    it("moves forwarding by renaming the old recipient in place when the user asked for it", async () => {
        m.redis.getdel.mockResolvedValue("move")
        m.recipient.findFirst.mockResolvedValueOnce(recipientRow()).mockResolvedValueOnce(null)

        await finalizeEmailChange(change)

        expect(m.redis.getdel).toHaveBeenCalledWith(expect.stringMatching(/^email-change:forwarding:user-1:/))
        expect(m.recipient.findFirst).toHaveBeenNthCalledWith(1, { where: { ...personal, email: "old@example.com" } })
        expect(m.recipient.update).toHaveBeenCalledWith({
            where: { id: "rcpt-old" },
            data: { email: "new@example.com", verified: true, verificationToken: null, verificationExpiry: null },
        })
        expect(m.audit).toHaveBeenCalledWith({
            action: "user.email_change",
            actorId: "user-1",
            targetId: "user-1",
            metadata: { previousEmail: "old@example.com", newEmail: "new@example.com", forwarding: "moved" },
        })
        expect(m.track).toHaveBeenCalledWith("user-1", "account_email_changed", { forwarding: "moved" })
    })

    it("adopts an existing recipient for the new address instead of duplicating it", async () => {
        m.redis.getdel.mockResolvedValue("move")
        m.recipient.findFirst
            .mockResolvedValueOnce(recipientRow())
            .mockResolvedValueOnce(
                recipientRow({ id: "rcpt-new", email: "new@example.com", isDefault: false, verified: false }),
            )

        await finalizeEmailChange(change)

        expect(m.recipient.update).toHaveBeenCalledWith({
            where: { id: "rcpt-new" },
            data: { verified: true, verificationToken: null, verificationExpiry: null },
        })
        expect(m.recipient.updateMany).toHaveBeenCalledWith({
            where: { ...personal, isDefault: true },
            data: { isDefault: false },
        })
        expect(m.recipient.update).toHaveBeenCalledWith({ where: { id: "rcpt-new" }, data: { isDefault: true } })
        // The old recipient keeps its aliases; it isn't renamed or deleted.
        expect(m.recipient.update).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: "rcpt-old" } }))
    })

    it("leaves recipients alone when the user chose to keep forwarding", async () => {
        await finalizeEmailChange(change)

        expect(m.recipient.findFirst).not.toHaveBeenCalled()
        expect(m.recipient.update).not.toHaveBeenCalled()
        expect(m.audit).toHaveBeenCalledWith(
            expect.objectContaining({ metadata: expect.objectContaining({ forwarding: "none" }) }),
        )
    })

    it("updates Stripe customers still billed to the previous address, and only those", async () => {
        m.subscriptionFindMany.mockResolvedValue([
            { providerCustomerId: "cus_match" },
            { providerCustomerId: "cus_custom" },
            { providerCustomerId: "cus_gone" },
        ])
        m.customersRetrieve.mockImplementation(async (id: string) => {
            if (id === "cus_match") return { id, deleted: false, email: "Old@Example.com" }
            if (id === "cus_custom") return { id, deleted: false, email: "billing@company.example" }
            return { id, deleted: true }
        })

        await finalizeEmailChange(change)

        expect(m.subscriptionFindMany).toHaveBeenCalledWith({
            where: { userId: "user-1", provider: "stripe", providerCustomerId: { not: null } },
            select: { providerCustomerId: true },
            distinct: ["providerCustomerId"],
        })
        expect(m.customersUpdate).toHaveBeenCalledTimes(1)
        expect(m.customersUpdate).toHaveBeenCalledWith("cus_match", { email: "new@example.com" })
    })

    it("tells the previous address where the account went", async () => {
        await finalizeEmailChange(change)
        expect(m.sendNotice).toHaveBeenCalledWith("old@example.com", "new@example.com")
    })

    it("never fails the committed change when a follow-up step fails", async () => {
        m.redis.getdel.mockRejectedValue(new Error("redis down"))
        m.subscriptionFindMany.mockResolvedValue([{ providerCustomerId: "cus_1" }])
        m.customersRetrieve.mockRejectedValue(new Error("stripe down"))

        await expect(finalizeEmailChange(change)).resolves.toBeUndefined()
        expect(m.sendNotice).toHaveBeenCalled()
        expect(m.audit).toHaveBeenCalled()
    })
})

describe("getAccountEmailForwarding", () => {
    it("reports whether the account email is a personal recipient, and the default", async () => {
        m.getRecipientByScopeAndEmail.mockResolvedValue(recipientRow())
        m.getDefaultRecipient.mockResolvedValue(recipientRow({ email: "inbox@example.com" }))

        await expect(getAccountEmailForwarding("user-1", "Old@Example.com")).resolves.toEqual({
            accountEmailIsRecipient: true,
            defaultRecipientEmail: "inbox@example.com",
        })
        expect(m.getRecipientByScopeAndEmail).toHaveBeenCalledWith(
            { userId: "user-1", organizationId: null, role: null },
            "old@example.com",
        )

        m.getRecipientByScopeAndEmail.mockResolvedValue(null)
        m.getDefaultRecipient.mockResolvedValue(null)
        await expect(getAccountEmailForwarding("user-1", "old@example.com")).resolves.toEqual({
            accountEmailIsRecipient: false,
            defaultRecipientEmail: null,
        })
    })
})
