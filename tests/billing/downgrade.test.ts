/**
 * Tests for BillingDowngradeService
 */
import { Prisma } from "@prisma/client"
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest"

// Mock dependencies
vi.mock("@/lib/prisma", () => {
    const mockPrisma = {
        user: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
        },
        alias: {
            count: vi.fn(),
            findMany: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        domain: {
            count: vi.fn(),
            findMany: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        recipient: {
            count: vi.fn(),
            findMany: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        drop: {
            findMany: vi.fn(),
            updateMany: vi.fn(),
            delete: vi.fn(),
            deleteMany: vi.fn(),
        },
        aliasRecipient: {
            findMany: vi.fn().mockResolvedValue([]),
            createMany: vi.fn().mockResolvedValue({ count: 0 }),
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        subscription: {
            count: vi.fn().mockResolvedValue(0),
        },
        auditLog: { create: vi.fn() },
        $executeRaw: vi.fn().mockResolvedValue(0),
        // Batch transaction: execute all operations and return results
        $transaction: vi.fn(async (arg: unknown) => {
            if (Array.isArray(arg)) {
                return Promise.all(arg)
            }
            // Interactive transaction: pass the prisma client itself
            if (typeof arg === "function") {
                return arg(mockPrisma)
            }
        }),
    }
    return { prisma: mockPrisma }
})

vi.mock("@/lib/email/send", () => ({
    sendDowngradeWarningEmail: vi.fn().mockResolvedValue({ success: true }),
    sendResourcesScheduledForRemovalEmail: vi.fn().mockResolvedValue({ success: true }),
    sendResourcesDeletedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendSubscriptionCanceledEmail: vi.fn().mockResolvedValue({ success: true }),
}))

// Mock limits - getPlanLimits returns free limits by default, getRecipientLimit returns 1
// The real functions rely on env-based price IDs which aren't set in tests
const mockGetPlanLimitsImpl = vi.fn().mockReturnValue({
    random: 10,
    custom: 1,
    domains: 0,
    apiRequests: 500,
    recipients: 1,
})
const mockGetRecipientLimitImpl = vi.fn().mockReturnValue(1)
const mockGetDropLimitsImpl = vi.fn().mockReturnValue({
    maxStorage: 1073741824, // 1GB
    maxExpiry: 7,
    downloadLimits: false,
    features: { downloadLimits: false },
})

vi.mock("@/lib/billing/limits", () => ({
    getPlanLimits: (...args: unknown[]) => mockGetPlanLimitsImpl(...args),
    getRecipientLimit: (...args: unknown[]) => mockGetRecipientLimitImpl(...args),
    getDropLimits: (...args: unknown[]) => mockGetDropLimitsImpl(...args),
}))

import { sendResourcesScheduledForRemovalEmail } from "@/lib/email/send"
import { prisma } from "@/lib/prisma"
import { BillingDowngradeService } from "@/lib/services/billing/downgrade"

const mockUserFindUnique = prisma.user.findUnique as Mock
const mockUserFindMany = prisma.user.findMany as Mock
const mockUserUpdate = prisma.user.update as Mock
const mockUserUpdateMany = prisma.user.updateMany as Mock
const mockAliasCount = prisma.alias.count as Mock
const mockAliasFindMany = prisma.alias.findMany as Mock
const mockAliasUpdateMany = prisma.alias.updateMany as Mock
const mockAliasDeleteMany = prisma.alias.deleteMany as Mock
const mockDomainCount = prisma.domain.count as Mock
const mockDomainFindMany = prisma.domain.findMany as Mock
const mockDomainUpdateMany = prisma.domain.updateMany as Mock
const mockDomainDeleteMany = prisma.domain.deleteMany as Mock
const mockRecipientCount = prisma.recipient.count as Mock
const mockRecipientFindMany = prisma.recipient.findMany as Mock
const mockRecipientUpdateMany = prisma.recipient.updateMany as Mock
const mockRecipientDeleteMany = prisma.recipient.deleteMany as Mock
const mockTransaction = (prisma as unknown as { $transaction: Mock }).$transaction

describe("BillingDowngradeService", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        // Default: free tier limits
        mockGetPlanLimitsImpl.mockReturnValue({
            random: 10,
            custom: 1,
            domains: 0,
            apiRequests: 500,
            recipients: 1,
        })
        mockGetRecipientLimitImpl.mockReturnValue(1)
        mockGetDropLimitsImpl.mockReturnValue({
            maxStorage: 1073741824, // 1GB
            maxExpiry: 7,
            downloadLimits: false,
            features: { downloadLimits: false },
        })
    })

    describe("recordDowngrade", () => {
        it("should set downgradedAt when not already set", async () => {
            mockUserUpdateMany.mockResolvedValue({ count: 1 })

            await BillingDowngradeService.recordDowngrade("user_1")

            expect(mockUserUpdateMany).toHaveBeenCalledWith({
                where: { id: "user_1", downgradedAt: null },
                data: { downgradedAt: expect.any(Date) },
            })
        })

        it("should be idempotent — not overwrite existing downgradedAt", async () => {
            mockUserUpdateMany.mockResolvedValue({ count: 0 })

            await BillingDowngradeService.recordDowngrade("user_1")

            expect(mockUserUpdateMany).toHaveBeenCalledTimes(1)
            // count: 0 means the condition (downgradedAt: null) didn't match
        })
    })

    describe("cancelDowngrade", () => {
        it("should clear downgradedAt and unschedule all resources atomically", async () => {
            mockUserUpdate.mockResolvedValue({})
            mockAliasUpdateMany.mockResolvedValue({ count: 3 })
            mockDomainUpdateMany.mockResolvedValue({ count: 1 })
            mockRecipientUpdateMany.mockResolvedValue({ count: 2 })

            await BillingDowngradeService.cancelDowngrade("user_1")

            // Should use batch $transaction for atomicity
            expect(mockTransaction).toHaveBeenCalledTimes(1)
            expect(mockTransaction).toHaveBeenCalledWith(expect.any(Array))
        })
    })

    describe("calculateExcess", () => {
        it("should correctly calculate excess per resource type", async () => {
            mockAliasCount
                .mockResolvedValueOnce(15) // random
                .mockResolvedValueOnce(3) // custom
            mockDomainCount.mockResolvedValue(2)
            mockRecipientCount.mockResolvedValue(4)

            const excess = await BillingDowngradeService.calculateExcess("user_1")

            expect(excess).toEqual({
                excessRandom: 5, // 15 - 10 (free limit)
                excessCustom: 2, // 3 - 1
                excessDomains: 2, // 2 - 0
                excessRecipients: 3, // 4 - 1
            })
        })

        it("should return zeros when within limits", async () => {
            mockAliasCount
                .mockResolvedValueOnce(5) // random
                .mockResolvedValueOnce(1) // custom
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(1)

            const excess = await BillingDowngradeService.calculateExcess("user_1")

            expect(excess).toEqual({
                excessRandom: 0,
                excessCustom: 0,
                excessDomains: 0,
                excessRecipients: 0,
            })
        })
    })

    describe("scheduleExcessForUser", () => {
        it("should cancel downgrade if user re-subscribed", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [{ id: "sub_1" }],
                downgradedAt: new Date(),
            })
            mockUserUpdate.mockResolvedValue({})
            mockAliasUpdateMany.mockResolvedValue({ count: 0 })
            mockDomainUpdateMany.mockResolvedValue({ count: 0 })
            mockRecipientUpdateMany.mockResolvedValue({ count: 0 })

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            // Should have called cancelDowngrade
            expect(mockUserUpdate).toHaveBeenCalledWith({
                where: { id: "user_1" },
                data: { downgradedAt: null },
            })
        })

        it("should skip if resources already scheduled", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
                downgradedAt: new Date(),
            })
            // Resources already scheduled
            mockAliasCount.mockResolvedValueOnce(5) // scheduled aliases
            mockDomainCount.mockResolvedValueOnce(0)
            mockRecipientCount.mockResolvedValueOnce(0)

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            // Should not schedule anything new
            expect(mockAliasFindMany).not.toHaveBeenCalled()
        })

        it("should schedule excess aliases, domains, and recipients", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
                downgradedAt: new Date(),
            })

            // No resources already scheduled
            mockAliasCount.mockResolvedValueOnce(0)
            mockDomainCount.mockResolvedValueOnce(0)
            mockRecipientCount.mockResolvedValueOnce(0)

            // Aliases: 12 random (excess = 2), 3 custom (excess = 2)
            const randomAliases = Array.from({ length: 12 }, (_, i) => ({ id: `random_${i}` }))
            const customAliases = Array.from({ length: 3 }, (_, i) => ({ id: `custom_${i}` }))

            mockAliasFindMany
                .mockResolvedValueOnce(randomAliases) // random aliases
                .mockResolvedValueOnce(customAliases) // custom aliases
                .mockResolvedValueOnce([
                    { email: "a@test.com", format: "RANDOM" },
                    { email: "b@test.com", format: "CUSTOM" },
                ]) // for email

            mockAliasUpdateMany.mockResolvedValue({ count: 4 })

            // Domains: 2 (all excess on free)
            const domains = [
                { id: "domain_1", domain: "example.com" },
                { id: "domain_2", domain: "test.com" },
            ]
            mockDomainFindMany.mockResolvedValue(domains)
            mockDomainUpdateMany.mockResolvedValue({ count: 2 })

            // Recipients: 3 (excess = 2)
            const recipients = [
                { id: "recip_1", email: "r1@test.com", isDefault: true, createdAt: new Date("2024-01-01") },
                { id: "recip_2", email: "r2@test.com", isDefault: false, createdAt: new Date("2024-02-01") },
                { id: "recip_3", email: "r3@test.com", isDefault: false, createdAt: new Date("2024-03-01") },
            ]
            mockRecipientFindMany
                .mockResolvedValueOnce(recipients)
                .mockResolvedValueOnce([{ email: "r2@test.com" }, { email: "r3@test.com" }]) // for email
            mockRecipientUpdateMany.mockResolvedValue({ count: 2 })

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            // Should use interactive $transaction for atomic scheduling
            expect(mockTransaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 120_000, maxWait: 10_000 })
            // Should have scheduled aliases
            expect(mockAliasUpdateMany).toHaveBeenCalled()
            // Should have scheduled domains
            expect(mockDomainUpdateMany).toHaveBeenCalled()
            // Should have scheduled recipients
            expect(mockRecipientUpdateMany).toHaveBeenCalled()
        })

        it("schedules nothing when the user could not be told", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
                downgradedAt: new Date(),
            })
            mockAliasCount.mockResolvedValueOnce(0)
            mockDomainCount.mockResolvedValueOnce(0)
            mockRecipientCount.mockResolvedValueOnce(0)
            mockAliasFindMany
                .mockResolvedValueOnce(Array.from({ length: 12 }, (_, i) => ({ id: `random_${i}` })))
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])
            mockDomainFindMany.mockResolvedValue([])
            mockRecipientFindMany.mockResolvedValue([])
            vi.mocked(sendResourcesScheduledForRemovalEmail).mockResolvedValueOnce({ success: false, error: "down" })

            await expect(BillingDowngradeService.scheduleExcessForUser("user_1")).rejects.toThrow("could not be sent")

            expect(mockTransaction).not.toHaveBeenCalled()
            expect(mockAliasUpdateMany).not.toHaveBeenCalled()
        })

        it("should clear downgradedAt when user is within free limits", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
                downgradedAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000),
            })

            // No resources already scheduled
            mockAliasCount.mockResolvedValueOnce(0)
            mockDomainCount.mockResolvedValueOnce(0)
            mockRecipientCount.mockResolvedValueOnce(0)

            // Within limits: 5 random, 1 custom, 0 domains, 1 recipient
            mockAliasFindMany
                .mockResolvedValueOnce(Array.from({ length: 5 }, (_, i) => ({ id: `r_${i}` }))) // random
                .mockResolvedValueOnce([{ id: "c_0" }]) // custom
            mockDomainFindMany.mockResolvedValue([])
            mockRecipientFindMany.mockResolvedValue([
                { id: "recip_1", email: "r@test.com", isDefault: true, createdAt: new Date() },
            ])

            mockUserUpdate.mockResolvedValue({})

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            // Should clear downgradedAt since within limits
            expect(mockUserUpdate).toHaveBeenCalledWith({
                where: { id: "user_1" },
                data: { downgradedAt: null },
            })
        })

        it("keeps downgradedAt through the Form retention grace when no other resources are excessive", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
                downgradedAt: new Date(),
            })
            mockAliasCount.mockResolvedValueOnce(0)
            mockDomainCount.mockResolvedValueOnce(0)
            mockRecipientCount.mockResolvedValueOnce(0)
            mockAliasFindMany
                .mockResolvedValueOnce(Array.from({ length: 5 }, (_, i) => ({ id: `r_${i}` })))
                .mockResolvedValueOnce([{ id: "c_0" }])
            mockDomainFindMany.mockResolvedValue([])
            mockRecipientFindMany.mockResolvedValue([
                { id: "recip_1", email: "r@test.com", isDefault: true, createdAt: new Date() },
            ])

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            expect(mockUserUpdate).not.toHaveBeenCalled()
        })
    })

    describe("excess aliases on a custom domain that is removed too", () => {
        const onDomain = Array.from({ length: 12 }, (_, i) => ({ id: `own_${i}`, domain: "mine.com" }))
        const shared = Array.from({ length: 10 }, (_, i) => ({ id: `shared_${i}`, domain: "anon.li" }))
        const ids = (aliases: { id: string }[]) => aliases.map((a) => a.id).sort()

        beforeEach(() => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                downgradedAt: new Date(Date.now() - 30 * 86400000),
                referralPlusUntil: null,
                subscriptions: [],
            })
            mockDomainFindMany.mockResolvedValue([{ id: "d1", domain: "mine.com" }])
            mockDomainDeleteMany.mockResolvedValue({ count: 1 })
            mockRecipientFindMany.mockResolvedValue([])
        })

        it("schedules them first, so the free allowance on anon.li stays", async () => {
            mockAliasCount.mockResolvedValue(0)
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)
            mockAliasFindMany
                .mockResolvedValueOnce([...shared, ...onDomain]) // random
                .mockResolvedValue([])

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            expect(mockAliasUpdateMany.mock.calls[0]![0].where.id.in.sort()).toEqual(ids(onDomain))
        })

        it("deletes them first when fewer aliases are in excess than scheduled", async () => {
            // 15 of 22 random aliases were scheduled; three of the others are gone.
            const scheduled = [...shared.slice(0, 3), ...onDomain]
            mockAliasCount.mockResolvedValueOnce(22).mockResolvedValueOnce(0)
            mockDomainCount.mockResolvedValue(1)
            mockAliasFindMany.mockResolvedValueOnce(scheduled).mockResolvedValue([])
            mockAliasDeleteMany.mockResolvedValue({ count: 0 })

            await BillingDowngradeService.deleteScheduledForUser("user_1")

            expect(mockAliasDeleteMany.mock.calls[0]![0].where.id.in.sort()).toEqual(ids(onDomain))
            expect(mockAliasUpdateMany).toHaveBeenCalledWith({
                where: { id: { in: ["shared_0", "shared_1", "shared_2"] } },
                data: { scheduledForRemovalAt: null },
            })
        })
    })

    describe("processSchedulingBatch", () => {
        it("should find and process eligible users", async () => {
            mockUserFindMany.mockResolvedValue([{ id: "user_1" }])

            // Mock the full scheduleExcessForUser path
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
                downgradedAt: new Date(),
            })
            mockAliasCount.mockResolvedValue(0)
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)
            mockAliasFindMany.mockResolvedValue([])
            mockDomainFindMany.mockResolvedValue([])
            mockRecipientFindMany.mockResolvedValue([])
            mockUserUpdate.mockResolvedValue({})

            const result = await BillingDowngradeService.processSchedulingBatch()

            expect(result.processed).toBe(1)
            expect(result.errors).toBe(0)
        })

        it("should handle errors gracefully", async () => {
            mockUserFindMany.mockResolvedValue([{ id: "user_1" }])
            mockUserFindUnique.mockRejectedValue(new Error("DB error"))

            const result = await BillingDowngradeService.processSchedulingBatch()

            expect(result.processed).toBe(0)
            expect(result.errors).toBe(1)
        })
    })

    describe("deleteScheduledForUser", () => {
        it("never deletes stored drops, however far the user is over the free storage limit", async () => {
            mockGetDropLimitsImpl.mockReturnValue({
                maxStorage: 100,
                maxExpiry: 7,
                downloadLimits: false,
                features: { downloadLimits: false },
            })
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
                storageUsed: BigInt(200),
            })
            mockAliasCount.mockResolvedValue(0)
            mockAliasFindMany.mockResolvedValue([])
            mockDomainCount.mockResolvedValue(0)
            mockDomainFindMany.mockResolvedValue([])
            mockRecipientFindMany.mockResolvedValue([])
            mockUserUpdate.mockResolvedValue({})

            await BillingDowngradeService.deleteScheduledForUser("user_1")

            expect(prisma.drop.findMany).not.toHaveBeenCalled()
            expect(prisma.drop.delete).not.toHaveBeenCalled()
            expect(prisma.drop.deleteMany).not.toHaveBeenCalled()
        })

        it("should delete excess and spare remaining", async () => {
            mockUserFindUnique.mockResolvedValueOnce({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [], // still on free tier
            })

            // Free limits: 10 random, 1 custom, 0 domains, 1 recipient
            // Current totals: 12 random, 3 custom, 2 domains, 3 recipients
            mockAliasCount
                .mockResolvedValueOnce(12) // all random
                .mockResolvedValueOnce(3) // all custom

            // Scheduled: 2 random, 2 custom
            mockAliasFindMany
                .mockResolvedValueOnce([{ id: "r_sched_1" }, { id: "r_sched_2" }]) // scheduled random
                .mockResolvedValueOnce([{ id: "c_sched_1" }, { id: "c_sched_2" }]) // scheduled custom
                .mockResolvedValueOnce([
                    { email: "shop@anon.li", userId: "user_1", organizationId: null, takenDownAt: null },
                ]) // their addresses, to reserve

            mockAliasDeleteMany.mockResolvedValue({ count: 4 })
            mockAliasUpdateMany.mockResolvedValue({ count: 0 })

            // Domains: all 2 scheduled
            mockDomainCount.mockResolvedValue(2)
            mockDomainFindMany.mockResolvedValue([{ id: "d_1" }, { id: "d_2" }])
            mockDomainDeleteMany.mockResolvedValue({ count: 2 })

            // Recipients: 3 total, 2 scheduled
            mockRecipientFindMany
                .mockResolvedValueOnce([{ id: "r_1", isDefault: true }, { id: "r_2" }, { id: "r_3" }])
                .mockResolvedValueOnce([{ id: "r_2" }, { id: "r_3" }]) // scheduled
            mockRecipientDeleteMany.mockResolvedValue({ count: 2 })

            mockUserUpdate.mockResolvedValue({})

            await BillingDowngradeService.deleteScheduledForUser("user_1")

            // Should use interactive $transaction for atomic deletion
            // whose limit leaves room for tens of thousands of aliases
            expect(mockTransaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 120_000, maxWait: 10_000 })

            // Should have deleted resources
            expect(mockAliasDeleteMany).toHaveBeenCalled()
            // The deleted addresses stay reserved for this account.
            expect(prisma.$executeRaw).toHaveBeenCalledWith(expect.anything(), [expect.any(String)], ["user_1"], [null])
            expect(mockDomainDeleteMany).toHaveBeenCalled()
            expect(mockRecipientDeleteMany).toHaveBeenCalled()
        })

        it("should spare all if user re-subscribed", async () => {
            // Set pro limits for this test
            mockGetPlanLimitsImpl.mockReturnValue({
                random: 10000,
                custom: 100,
                domains: 10,
                apiRequests: 100000,
                recipients: 10,
            })
            mockGetRecipientLimitImpl.mockReturnValue(10)

            const futureDate = new Date(Date.now() + 30 * 86400000)
            mockUserFindUnique.mockResolvedValueOnce({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [
                    {
                        status: "active",
                        product: "bundle",
                        tier: "pro",
                        currentPeriodEnd: futureDate,
                    },
                ],
            })

            // Pro limits: hidden 10k random cap, 100 custom, 10 domains, 10 recipients
            // Current totals are all under pro limits
            mockAliasCount
                .mockResolvedValueOnce(15) // random — within hidden cap
                .mockResolvedValueOnce(5) // custom — within 100

            // Scheduled aliases: 5 were scheduled but shouldn't be deleted
            mockAliasFindMany
                .mockResolvedValueOnce([{ id: "r1" }, { id: "r2" }, { id: "r3" }]) // scheduled random
                .mockResolvedValueOnce([{ id: "c1" }, { id: "c2" }]) // scheduled custom

            mockAliasUpdateMany.mockResolvedValue({ count: 5 }) // spare all

            mockDomainCount.mockResolvedValue(2) // within 10
            mockDomainFindMany.mockResolvedValue([{ id: "d1" }]) // 1 scheduled
            mockDomainUpdateMany.mockResolvedValue({ count: 1 }) // spare

            mockRecipientFindMany
                .mockResolvedValueOnce([{ id: "rec1", isDefault: true }, { id: "rec2" }, { id: "rec3" }])
                .mockResolvedValueOnce([{ id: "rec2" }]) // 1 scheduled

            mockRecipientUpdateMany.mockResolvedValue({ count: 1 }) // spare

            mockUserUpdate.mockResolvedValue({})

            await BillingDowngradeService.deleteScheduledForUser("user_1")

            // Should NOT delete anything (all excess is 0 since plan has high limits)
            expect(mockAliasDeleteMany).not.toHaveBeenCalled()
            expect(mockDomainDeleteMany).not.toHaveBeenCalled()
            expect(mockRecipientDeleteMany).not.toHaveBeenCalled()

            // Should have spared all scheduled random/custom aliases
            expect(mockAliasUpdateMany).toHaveBeenCalledWith({
                where: { id: { in: ["r1", "r2", "r3", "c1", "c2"] } },
                data: { scheduledForRemovalAt: null },
            })
        })
    })

    describe("processDeletionBatch", () => {
        it("should find users with expired scheduled resources and process them", async () => {
            // Users with scheduled aliases
            mockAliasFindMany.mockResolvedValueOnce([{ userId: "user_1" }])
            // Users with scheduled domains
            mockDomainFindMany.mockResolvedValueOnce([{ userId: "user_1" }])
            // Users with scheduled recipients
            mockRecipientFindMany.mockResolvedValueOnce([{ userId: "user_2" }])

            // Mock the full deleteScheduledForUser path for each user
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
            })

            // Simplified: no excess after deletion check
            mockAliasCount.mockResolvedValue(5)
            mockAliasFindMany.mockResolvedValue([])
            mockDomainCount.mockResolvedValue(0)
            mockDomainFindMany.mockResolvedValue([])
            mockRecipientFindMany.mockResolvedValue([])
            mockUserUpdate.mockResolvedValue({})

            const result = await BillingDowngradeService.processDeletionBatch()

            expect(result.processed).toBeGreaterThanOrEqual(0)
        })
    })

    describe("billing-loss drop grace", () => {
        const mockDropUpdateMany = prisma.drop.updateMany as Mock
        const mockExecuteRaw = (prisma as unknown as { $executeRaw: Mock }).$executeRaw

        it("stamps only unlimited standalone drops and records the grace marker", async () => {
            mockDropUpdateMany.mockResolvedValue({ count: 2 })
            mockUserUpdateMany.mockResolvedValue({ count: 1 })

            const expiry = await BillingDowngradeService.handlePersonalSubscriptionLoss("user_1", null, {
                notify: false,
            })

            expect(mockDropUpdateMany).toHaveBeenCalledWith({
                where: {
                    userId: "user_1",
                    organizationId: null,
                    expiresAt: null,
                    deletedAt: null,
                    formSubmission: null,
                    formStagingId: null,
                    uploadTokens: { none: { formId: { not: null } } },
                },
                data: { expiresAt: expiry, billingGraceExpiresAt: expiry },
            })
            expect(mockUserUpdateMany).toHaveBeenCalledWith({
                where: { id: "user_1", downgradedAt: null },
                data: { downgradedAt: expect.any(Date) },
            })
        })

        it("notifies only when asked to", async () => {
            const resend = await import("@/lib/email/send")
            mockDropUpdateMany.mockResolvedValue({ count: 0 })
            mockUserUpdateMany.mockResolvedValue({ count: 1 })
            mockAliasCount.mockResolvedValue(0)
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)

            await BillingDowngradeService.handlePersonalSubscriptionLoss("user_1", "u@example.com", { notify: false })
            expect(resend.sendSubscriptionCanceledEmail).not.toHaveBeenCalled()

            await BillingDowngradeService.handlePersonalSubscriptionLoss("user_1", "u@example.com", { notify: true })
            expect(resend.sendSubscriptionCanceledEmail).toHaveBeenCalledWith("u@example.com", {
                stampedDrops: 0,
                dropExpiry: expect.any(Date),
                formRetentionDate: expect.any(Date),
                href: "/dashboard/billing",
            })
        })

        it("records that the Form deletion was announced only when the email went out", async () => {
            const resend = await import("@/lib/email/send")
            const auditCreate = prisma.auditLog.create as Mock
            mockDropUpdateMany.mockResolvedValue({ count: 0 })
            mockUserUpdateMany.mockResolvedValue({ count: 1 })
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)
            const lose = () =>
                BillingDowngradeService.handlePersonalSubscriptionLoss("user_1", "u@example.com", { notify: true })

            mockAliasCount.mockResolvedValue(0)
            vi.mocked(resend.sendSubscriptionCanceledEmail).mockResolvedValueOnce({ success: false, error: "down" })
            await lose()
            expect(auditCreate).not.toHaveBeenCalled()

            await lose()
            const announced = vi.mocked(resend.sendSubscriptionCanceledEmail).mock.calls.at(-1)![1].formRetentionDate
            expect(auditCreate).toHaveBeenCalledExactlyOnceWith({
                data: {
                    action: "form.retention_notice",
                    actorId: "system",
                    targetId: "user_1",
                    organizationId: null,
                    metadata: JSON.stringify({ retentionDays: 30, deleteFrom: announced }),
                },
            })

            // The other email announces the same date.
            mockAliasCount.mockResolvedValue(500)
            await lose()
            expect(resend.sendDowngradeWarningEmail).toHaveBeenCalledTimes(1)
            expect(auditCreate).toHaveBeenCalledTimes(2)
        })

        it("tells an over-limit user how many drops got the grace expiry and when", async () => {
            const resend = await import("@/lib/email/send")
            mockDropUpdateMany.mockResolvedValue({ count: 3 })
            mockUserUpdateMany.mockResolvedValue({ count: 1 })
            mockUserFindUnique.mockResolvedValue({ referralPlusUntil: null, subscriptions: [] })
            mockAliasCount.mockResolvedValue(500)
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)

            const expiry = await BillingDowngradeService.handlePersonalSubscriptionLoss("user_1", "u@example.com", {
                notify: true,
            })

            expect(resend.sendDowngradeWarningEmail).toHaveBeenCalledWith(
                "u@example.com",
                expect.objectContaining({ excessRandom: expect.any(Number) }),
                expect.any(Date),
                expect.any(Date),
                { count: 3, expiresAt: expiry },
            )
        })

        function executedSql() {
            const [strings, ...values] = mockExecuteRaw.mock.calls[0]!
            return Prisma.sql(strings as string[], ...(values as unknown[]))
        }

        function setupCancel() {
            mockUserFindUnique.mockResolvedValue({ referralPlusUntil: null, subscriptions: [] })
            mockUserUpdate.mockResolvedValue({})
            mockAliasUpdateMany.mockResolvedValue({ count: 0 })
            mockDomainUpdateMany.mockResolvedValue({ count: 0 })
            mockRecipientUpdateMany.mockResolvedValue({ count: 0 })
            mockExecuteRaw.mockResolvedValue(3)
        }

        it("restores grace-stamped drops to unlimited when the plan allows no expiry", async () => {
            setupCancel()
            mockGetDropLimitsImpl.mockReturnValue({ maxStorage: 1, maxExpiry: -1, downloadLimits: true, features: {} })

            await BillingDowngradeService.cancelDowngrade("user_1")

            expect(mockExecuteRaw).toHaveBeenCalledTimes(1)
            const sql = executedSql()
            // Only un-stamp an expiry that is still the stamped grace value,
            // scoped to the user's personal, non-Form drops.
            expect(sql.sql).toContain('WHEN "expiresAt" = "billing_grace_expires_at" THEN NULL')
            expect(sql.sql).toContain('"billing_grace_expires_at" = NULL')
            expect(sql.sql).toContain('"organizationId" IS NULL')
            expect(sql.sql).toContain('"form_staging_id" IS NULL')
            expect(sql.sql).toContain('"form_submissions"')
            expect(sql.values).toEqual(["user_1"])
        })

        it("restores only up to the current plan's longest expiry when it has no unlimited option", async () => {
            setupCancel()
            mockGetDropLimitsImpl.mockReturnValue({ maxStorage: 1, maxExpiry: 30, downloadLimits: true, features: {} })

            await BillingDowngradeService.cancelDowngrade("user_1")

            const sql = executedSql()
            expect(sql.sql).toMatch(
                /SET "expiresAt" = CASE\s+WHEN "expiresAt" = "billing_grace_expires_at" THEN GREATEST\("expiresAt",/,
            )
            const restoredTo = sql.values.find((v): v is Date => v instanceof Date)!
            const days = (restoredTo.getTime() - Date.now()) / 86400000
            expect(days).toBeGreaterThan(29.9)
            expect(days).toBeLessThanOrEqual(30)
            // Uses the user's current entitlement (subscriptions + referral Plus).
            expect(mockGetDropLimitsImpl).toHaveBeenCalledWith({ referralPlusUntil: null, subscriptions: [] })
        })

        it("re-arms the expiry warning for restored drops", async () => {
            setupCancel()

            await BillingDowngradeService.cancelDowngrade("user_1")

            expect(executedSql().sql).toMatch(
                /"expiryNotifiedAt" = CASE\s+WHEN "expiresAt" = "billing_grace_expires_at" THEN NULL/,
            )
        })

        it("checks for an entitling personal subscription within the access grace", async () => {
            const mockSubscriptionCount = (prisma as unknown as { subscription: { count: Mock } }).subscription.count
            mockSubscriptionCount.mockResolvedValueOnce(1)

            await expect(BillingDowngradeService.hasActivePersonalSubscription("user_1")).resolves.toBe(true)
            expect(mockSubscriptionCount).toHaveBeenCalledWith({
                where: expect.objectContaining({
                    userId: "user_1",
                    organizationId: null,
                    status: { in: ["active", "trialing"] },
                }),
            })
        })
    })

    describe("referral Plus during downgrade", () => {
        it("resolves excess against the user's current entitlement (referral Plus included)", async () => {
            const referralUser = { referralPlusUntil: new Date(Date.now() + 86400000), subscriptions: [] }
            mockUserFindUnique.mockResolvedValue(referralUser)
            mockGetPlanLimitsImpl.mockReturnValue({
                random: 100,
                custom: 10,
                domains: 1,
                apiRequests: 0,
                recipients: 5,
            })
            mockAliasCount.mockResolvedValueOnce(15).mockResolvedValueOnce(3)
            mockDomainCount.mockResolvedValue(1)
            mockRecipientCount.mockResolvedValue(4)

            const excess = await BillingDowngradeService.calculateExcess("user_1")

            expect(mockGetPlanLimitsImpl).toHaveBeenCalledWith(referralUser)
            expect(excess).toEqual({ excessRandom: 0, excessCustom: 0, excessDomains: 0, excessRecipients: 0 })
        })

        it("does not schedule resources while referral Plus is active and keeps the downgrade marker", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                downgradedAt: new Date(Date.now() - 30 * 86400000),
                referralPlusUntil: new Date(Date.now() + 86400000),
                subscriptions: [],
            })
            mockAliasCount.mockResolvedValue(0)
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            expect(mockAliasFindMany).not.toHaveBeenCalled()
            expect(mockTransaction).not.toHaveBeenCalled()
            expect(mockUserUpdate).not.toHaveBeenCalled()
        })

        it("excludes active referral Plus holders from the scheduling batch", async () => {
            mockUserFindMany.mockResolvedValue([])

            await BillingDowngradeService.processSchedulingBatch()

            expect(mockUserFindMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        OR: [{ referralPlusUntil: null }, { referralPlusUntil: { lte: expect.any(Date) } }],
                    }),
                }),
            )
        })
    })

    describe("deleteScheduledForUser alias integrity", () => {
        const mockAliasRecipientFindMany = (prisma as unknown as { aliasRecipient: { findMany: Mock } }).aliasRecipient
            .findMany
        const mockAliasRecipientCreateMany = (prisma as unknown as { aliasRecipient: { createMany: Mock } })
            .aliasRecipient.createMany
        const mockAliasRecipientUpdateMany = (prisma as unknown as { aliasRecipient: { updateMany: Mock } })
            .aliasRecipient.updateMany

        function setupFreeUser() {
            mockUserFindUnique.mockResolvedValueOnce({
                id: "user_1",
                email: "test@example.com",
                subscriptions: [],
                referralPlusUntil: null,
            })
            mockAliasCount.mockResolvedValue(0)
            mockAliasFindMany.mockResolvedValue([])
        }

        it("deletes a removed domain's personal aliases in the same transaction", async () => {
            setupFreeUser()
            mockDomainCount.mockResolvedValue(1)
            mockDomainFindMany.mockResolvedValue([{ id: "d_1", domain: "example.com" }])
            mockRecipientFindMany.mockResolvedValue([])

            await BillingDowngradeService.deleteScheduledForUser("user_1")

            expect(mockAliasDeleteMany).toHaveBeenCalledWith({
                where: { userId: "user_1", organizationId: null, domain: { in: ["example.com"] } },
            })
            expect(mockDomainDeleteMany).toHaveBeenCalledWith({ where: { id: { in: ["d_1"] } } })
            const aliasDeleteOrder = mockAliasDeleteMany.mock.invocationCallOrder[0]!
            const domainDeleteOrder = mockDomainDeleteMany.mock.invocationCallOrder[0]!
            expect(aliasDeleteOrder).toBeLessThan(domainDeleteOrder)
        })

        it("counts a removed domain's aliases in the deletion email", async () => {
            const resend = await import("@/lib/email/send")
            setupFreeUser()
            mockDomainCount.mockResolvedValue(1)
            mockDomainFindMany.mockResolvedValue([{ id: "d_1", domain: "example.com" }])
            mockRecipientFindMany.mockResolvedValue([])
            mockAliasDeleteMany.mockResolvedValueOnce({ count: 4 })

            await BillingDowngradeService.deleteScheduledForUser("user_1")

            expect(resend.sendResourcesDeletedEmail).toHaveBeenCalledWith(
                "test@example.com",
                expect.objectContaining({ aliasesDeleted: 4, domainsDeleted: 1 }),
            )
        })

        it("repoints aliases routed to a deleted recipient before deleting it", async () => {
            setupFreeUser()
            mockDomainCount.mockResolvedValue(0)
            mockDomainFindMany.mockResolvedValue([])
            mockRecipientFindMany
                .mockResolvedValueOnce([
                    { id: "rec_default", isDefault: true },
                    { id: "rec_gone", isDefault: false },
                    { id: "rec_kept", isDefault: false },
                ])
                .mockResolvedValueOnce([{ id: "rec_gone" }]) // scheduled
            mockGetRecipientLimitImpl.mockReturnValue(2)
            mockAliasRecipientFindMany
                // Join rows to the deleted recipient
                .mockResolvedValueOnce([
                    { aliasId: "alias_only_gone", isPrimary: true },
                    { aliasId: "alias_shared", isPrimary: true },
                ])
                // Surviving join rows of the affected aliases
                .mockResolvedValueOnce([{ id: "ar_shared_kept", aliasId: "alias_shared", isPrimary: false }])

            await BillingDowngradeService.deleteScheduledForUser("user_1")

            // Alias left without recipients gets the default as its primary.
            expect(mockAliasRecipientCreateMany).toHaveBeenCalledWith({
                data: [{ aliasId: "alias_only_gone", recipientId: "rec_default", ordinal: 0, isPrimary: true }],
                skipDuplicates: true,
            })
            // Alias that keeps another recipient promotes it to primary.
            expect(mockAliasRecipientUpdateMany).toHaveBeenCalledWith({
                where: { id: { in: ["ar_shared_kept"] } },
                data: { isPrimary: true },
            })
            // Legacy single-recipient pointer is repointed.
            expect(mockAliasUpdateMany).toHaveBeenCalledWith({
                where: { recipientId: { in: ["rec_gone"] } },
                data: { recipientId: "rec_default" },
            })
            expect(mockRecipientDeleteMany).toHaveBeenCalledWith({ where: { id: { in: ["rec_gone"] } } })
            const reassignOrder = mockAliasRecipientCreateMany.mock.invocationCallOrder[0]!
            const deleteOrder = mockRecipientDeleteMany.mock.invocationCallOrder[0]!
            expect(reassignOrder).toBeLessThan(deleteOrder)
        })
    })

    describe("dunning does not start the resource-deletion clock", () => {
        const mockSubscriptionCount = (prisma as unknown as { subscription: { count: Mock } }).subscription.count

        it("does not schedule resources while a personal Stripe subscription is in dunning", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                downgradedAt: new Date(Date.now() - 10 * 86400000),
                referralPlusUntil: null,
                subscriptions: [],
            })
            mockSubscriptionCount.mockResolvedValueOnce(1)

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            expect(mockSubscriptionCount).toHaveBeenCalledWith({
                where: {
                    userId: "user_1",
                    organizationId: null,
                    provider: "stripe",
                    status: "past_due",
                    lossNotifiedAt: null,
                },
            })
            expect(mockAliasFindMany).not.toHaveBeenCalled()
            expect(mockTransaction).not.toHaveBeenCalled()
            expect(mockUserUpdate).not.toHaveBeenCalled()
        })

        it("stops deferring once the dunning bound has passed", async () => {
            await expect(
                BillingDowngradeService.isInDunning("user_1", new Date(Date.now() - 90 * 86400000)),
            ).resolves.toBe(false)
            expect(mockSubscriptionCount).not.toHaveBeenCalled()
        })

        it("excludes users in dunning from the scheduling batch", async () => {
            mockUserFindMany.mockResolvedValue([])

            await BillingDowngradeService.processSchedulingBatch()

            const where = mockUserFindMany.mock.calls[0]![0].where
            expect(where.AND).toContainEqual({
                OR: [
                    { downgradedAt: { lte: expect.any(Date) } },
                    {
                        subscriptions: {
                            none: {
                                organizationId: null,
                                provider: "stripe",
                                status: "past_due",
                                lossNotifiedAt: null,
                            },
                        },
                    },
                ],
            })
        })

        it("restarts the clock on the first terminal loss signal", async () => {
            const mockDropUpdateMany = prisma.drop.updateMany as Mock
            mockDropUpdateMany.mockResolvedValue({ count: 0 })
            mockUserUpdateMany.mockResolvedValue({ count: 1 })
            mockAliasCount.mockResolvedValue(0)
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)

            await BillingDowngradeService.handlePersonalSubscriptionLoss("user_1", "u@example.com", { notify: true })

            // Unconditional (no downgradedAt: null guard): a marker set during
            // dunning must not shorten the announced 7+7-day window.
            expect(mockUserUpdateMany).toHaveBeenCalledWith({
                where: { id: "user_1" },
                data: { downgradedAt: expect.any(Date) },
            })
        })
    })
    describe("team-subscription entitlement (matches live enforcement)", () => {
        const teamSub = {
            id: "org_sub",
            status: "active",
            product: "business",
            tier: "pro",
            currentPeriodEnd: new Date(Date.now() + 20 * 86400000),
        }

        it("resolves excess with inherited team subscriptions included", async () => {
            mockUserFindUnique.mockResolvedValue({
                referralPlusUntil: null,
                subscriptions: [],
                memberships: [{ organization: { subscriptions: [teamSub] } }],
            })
            mockAliasCount.mockResolvedValue(0)
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)

            await BillingDowngradeService.calculateExcess("user_1")

            expect(mockGetPlanLimitsImpl).toHaveBeenCalledWith({ referralPlusUntil: null, subscriptions: [teamSub] })
        })

        it("does not schedule a team member's personal resources and keeps the marker", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                downgradedAt: new Date(Date.now() - 30 * 86400000),
                referralPlusUntil: null,
                subscriptions: [],
                memberships: [{ organization: { subscriptions: [teamSub] } }],
            })

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            expect(mockAliasFindMany).not.toHaveBeenCalled()
            expect(mockTransaction).not.toHaveBeenCalled()
            expect(mockUserUpdate).not.toHaveBeenCalled()
        })

        it("excludes members of an entitled team from the scheduling batch", async () => {
            mockUserFindMany.mockResolvedValue([])

            await BillingDowngradeService.processSchedulingBatch()

            const where = mockUserFindMany.mock.calls[0]![0].where
            expect(where.memberships).toEqual({
                none: {
                    organization: {
                        subscriptions: {
                            some: {
                                OR: [
                                    expect.objectContaining({ status: { in: ["active", "trialing"] } }),
                                    // Stripe may still recover the team's payment.
                                    expect.objectContaining({ status: "past_due", lossNotifiedAt: null }),
                                ],
                            },
                        },
                    },
                },
            })
        })

        it("does not schedule or delete a member's resources while the team's payment is being retried", async () => {
            const mockSubscriptionCount = prisma.subscription.count as unknown as Mock
            mockSubscriptionCount.mockImplementation(async ({ where }) => (where.organization ? 1 : 0))
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                downgradedAt: new Date(Date.now() - 30 * 86400000),
                referralPlusUntil: null,
                subscriptions: [],
                memberships: [{ organization: { subscriptions: [] } }],
            })

            await BillingDowngradeService.scheduleExcessForUser("user_1")
            await BillingDowngradeService.deleteScheduledForUser("user_1")
            mockSubscriptionCount.mockReset().mockResolvedValue(0)

            expect(mockAliasFindMany).not.toHaveBeenCalled()
            expect(mockTransaction).not.toHaveBeenCalled()
            expect(mockUserUpdate).not.toHaveBeenCalled()
        })

        it("spares scheduled resources the team plan still covers at deletion time", async () => {
            mockUserFindUnique.mockResolvedValueOnce({
                id: "user_1",
                email: "test@example.com",
                referralPlusUntil: null,
                subscriptions: [],
                memberships: [{ organization: { subscriptions: [teamSub] } }],
            })
            // Pro-like limits via the team: unlimited random aliases.
            mockGetPlanLimitsImpl.mockReturnValue({
                random: -1,
                custom: 100,
                domains: 10,
                apiRequests: 0,
                recipients: 10,
            })
            mockGetRecipientLimitImpl.mockReturnValue(10)
            mockAliasCount.mockResolvedValueOnce(50).mockResolvedValueOnce(2)
            mockAliasFindMany.mockResolvedValueOnce([{ id: "r1" }, { id: "r2" }]).mockResolvedValueOnce([])
            mockDomainCount.mockResolvedValue(2)
            mockDomainFindMany.mockResolvedValue([{ id: "d1", domain: "a.com" }])
            mockRecipientFindMany.mockResolvedValueOnce([{ id: "rec1", isDefault: true }]).mockResolvedValueOnce([])

            await BillingDowngradeService.deleteScheduledForUser("user_1")

            expect(mockAliasDeleteMany).not.toHaveBeenCalled()
            expect(mockDomainDeleteMany).not.toHaveBeenCalled()
            expect(mockAliasUpdateMany).toHaveBeenCalledWith({
                where: { id: { in: ["r1", "r2"] } },
                data: { scheduledForRemovalAt: null },
            })
        })

        it("schedules only excess domains, and nothing for an unlimited allowance", async () => {
            mockUserFindUnique.mockResolvedValue({
                id: "user_1",
                email: "test@example.com",
                downgradedAt: new Date(Date.now() - 30 * 86400000),
                referralPlusUntil: null,
                subscriptions: [],
            })
            mockGetPlanLimitsImpl.mockReturnValue({ random: -1, custom: 10, domains: 1, apiRequests: 0, recipients: 5 })
            mockAliasCount.mockResolvedValue(0)
            mockDomainCount.mockResolvedValue(0)
            mockRecipientCount.mockResolvedValue(0)
            mockAliasFindMany
                .mockResolvedValueOnce(Array.from({ length: 30 }, (_, i) => ({ id: `random_${i}` })))
                .mockResolvedValueOnce([])
                .mockResolvedValueOnce([])
            mockDomainFindMany.mockResolvedValue([
                { id: "d1", domain: "a.com" },
                { id: "d2", domain: "b.com" },
            ])
            mockDomainUpdateMany.mockResolvedValue({ count: 1 })
            mockRecipientFindMany.mockResolvedValue([])

            await BillingDowngradeService.scheduleExcessForUser("user_1")

            // Unlimited random aliases: none scheduled.
            expect(mockAliasUpdateMany).not.toHaveBeenCalled()
            const domainCall = mockDomainUpdateMany.mock.calls[0]![0]
            expect(domainCall.where.id.in).toHaveLength(1)
        })
    })

    describe("processReferralPlusLapses", () => {
        const lapsed = new Date(Date.now() - 86400000)

        it("selects only lapsed, not-yet-handled referral Plus windows", async () => {
            mockUserFindMany.mockResolvedValue([])

            await BillingDowngradeService.processReferralPlusLapses()

            expect(mockUserFindMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        referralPlusUntil: { not: null, lte: expect.any(Date) },
                        referralPlusLapseHandledAt: null,
                    },
                }),
            )
        })

        it("records a downgrade for a referral-only user and stamps the lapse handled", async () => {
            mockUserFindMany.mockResolvedValue([
                { id: "user_1", downgradedAt: null, referralPlusUntil: lapsed, subscriptions: [], memberships: [] },
            ])
            mockUserUpdateMany.mockResolvedValue({ count: 1 })

            const result = await BillingDowngradeService.processReferralPlusLapses()

            expect(result).toEqual({ recorded: 1, skipped: 0, errors: 0 })
            expect(mockUserUpdateMany).toHaveBeenCalledWith({
                where: { id: "user_1", downgradedAt: null, referralPlusUntil: { lte: expect.any(Date) } },
                data: { downgradedAt: expect.any(Date) },
            })
            expect(mockUserUpdateMany).toHaveBeenCalledWith({
                where: { id: "user_1", referralPlusUntil: { lte: expect.any(Date) }, referralPlusLapseHandledAt: null },
                data: { referralPlusLapseHandledAt: expect.any(Date) },
            })
        })

        it("does not downgrade users still entitled by a personal or team plan, but stamps them", async () => {
            mockUserFindMany.mockResolvedValue([
                {
                    id: "personal",
                    downgradedAt: null,
                    referralPlusUntil: lapsed,
                    memberships: [],
                    subscriptions: [
                        {
                            status: "active",
                            product: "bundle",
                            tier: "plus",
                            currentPeriodEnd: new Date(Date.now() + 5 * 86400000),
                        },
                    ],
                },
                {
                    id: "team",
                    downgradedAt: null,
                    referralPlusUntil: lapsed,
                    subscriptions: [],
                    memberships: [
                        {
                            organization: {
                                subscriptions: [
                                    { status: "active", product: "business", tier: "pro", currentPeriodEnd: null },
                                ],
                            },
                        },
                    ],
                },
            ])
            mockUserUpdateMany.mockResolvedValue({ count: 1 })

            const result = await BillingDowngradeService.processReferralPlusLapses()

            expect(result).toEqual({ recorded: 0, skipped: 2, errors: 0 })
            for (const call of mockUserUpdateMany.mock.calls) {
                expect(call[0].data).not.toHaveProperty("downgradedAt")
            }
            expect(mockUserUpdateMany).toHaveBeenCalledTimes(2)
        })

        it("keeps an existing downgrade marker instead of restarting it", async () => {
            mockUserFindMany.mockResolvedValue([
                {
                    id: "user_1",
                    downgradedAt: new Date(Date.now() - 3 * 86400000),
                    referralPlusUntil: lapsed,
                    subscriptions: [],
                    memberships: [],
                },
            ])
            mockUserUpdateMany.mockResolvedValue({ count: 1 })

            const result = await BillingDowngradeService.processReferralPlusLapses()

            expect(result.recorded).toBe(0)
            expect(mockUserUpdateMany).toHaveBeenCalledTimes(1)
            expect(mockUserUpdateMany.mock.calls[0]![0].data).toHaveProperty("referralPlusLapseHandledAt")
        })
    })
})
