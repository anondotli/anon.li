import { beforeEach, describe, expect, it, vi } from "vitest"

const {
    submissionFindMany,
    submissionDelete,
    formFindMany,
    usageCount,
    usageDeleteMany,
    auditFindMany,
    getFormOwnerEntitlements,
} = vi.hoisted(() => ({
    submissionFindMany: vi.fn(),
    submissionDelete: vi.fn(),
    formFindMany: vi.fn(),
    usageCount: vi.fn(),
    usageDeleteMany: vi.fn(),
    auditFindMany: vi.fn(),
    getFormOwnerEntitlements: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        formSubmission: {
            findMany: submissionFindMany,
            delete: submissionDelete,
        },
        form: { findMany: formFindMany },
        formUsageEvent: {
            count: usageCount,
            deleteMany: usageDeleteMany,
        },
        auditLog: { findMany: auditFindMany },
    },
}))
vi.mock("@/lib/services/form/entitlements", () => ({ getFormOwnerEntitlements }))
vi.mock("@/lib/services/drop/service", () => ({ DropService: { deleteDrop: vi.fn() } }))
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

import { FormCleanupService } from "@/lib/services/form/cleanup"

const DAY_MS = 24 * 60 * 60 * 1000

function candidate() {
    return {
        id: "submission-1",
        formId: "form-1",
        createdAt: new Date(Date.now() - 60 * DAY_MS),
        attachedDropId: null,
    }
}

function personalForm(downgradedAt: Date | null = null) {
    return {
        id: "form-1",
        userId: "owner-1",
        organizationId: null,
        user: { downgradedAt, subscriptions: [] },
        organization: null,
    }
}

beforeEach(() => {
    vi.clearAllMocks()
    submissionFindMany.mockResolvedValue([candidate()])
    formFindMany.mockResolvedValue([personalForm()])
    submissionDelete.mockResolvedValue({})
    // The owner was told, and the date in that email has passed: only the
    // guards below decide. The notice itself is covered in retention-notice.test.ts.
    auditFindMany.mockResolvedValue([
        {
            action: "form.retention_notice",
            metadata: JSON.stringify({ retentionDays: 30, deleteFrom: new Date(Date.now() - DAY_MS) }),
            createdAt: new Date(Date.now() - 15 * DAY_MS),
        },
    ])
    getFormOwnerEntitlements.mockResolvedValue({
        limits: { retentionDays: 30 },
        tiers: { form: "free", drop: "free" },
        subscribed: true,
    })
})

describe("FormCleanupService retention safety", () => {
    it("fails closed when authoritative entitlements cannot be resolved", async () => {
        getFormOwnerEntitlements.mockRejectedValue(new Error("database unavailable"))

        await expect(FormCleanupService.cleanupExpiredSubmissions()).resolves.toEqual({
            found: 1,
            deleted: 0,
            errors: [],
        })
        expect(submissionDelete).not.toHaveBeenCalled()
    })

    it("does not apply Free retention to a lapsed org until a grace deadline exists", async () => {
        formFindMany.mockResolvedValue([
            {
                id: "form-1",
                userId: null,
                organizationId: "org-1",
                user: null,
                organization: { formRetentionGraceUntil: null },
            },
        ])
        getFormOwnerEntitlements.mockResolvedValue({
            limits: { retentionDays: 30 },
            tiers: { form: "free", drop: "free" },
            subscribed: false,
        })

        await FormCleanupService.cleanupExpiredSubmissions()
        expect(submissionDelete).not.toHaveBeenCalled()
    })

    describe("team plans that may still return", () => {
        const unsubscribed = {
            limits: { retentionDays: 30 },
            tiers: { form: "free", drop: "free" },
            subscribed: false,
        }
        const passedDeadline = new Date(Date.now() - DAY_MS)

        function teamForm(organization: { formRetentionGraceUntil: Date | null; subscriptions: { id: string }[] }) {
            return { id: "form-1", userId: null, organizationId: "org-1", user: null, organization }
        }

        function memberForm(organization: { formRetentionGraceUntil: Date | null; subscriptions: { id: string }[] }) {
            return {
                ...personalForm(),
                user: { downgradedAt: null, subscriptions: [], memberships: [{ organization }] },
            }
        }

        it("keeps team responses while the payment is retried, even past an earlier deadline", async () => {
            getFormOwnerEntitlements.mockResolvedValue(unsubscribed)
            formFindMany.mockResolvedValue([
                teamForm({ formRetentionGraceUntil: passedDeadline, subscriptions: [{ id: "sub-1" }] }),
            ])

            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).not.toHaveBeenCalled()
        })

        it("purges team responses once the plan is gone and the deadline has passed", async () => {
            getFormOwnerEntitlements.mockResolvedValue(unsubscribed)
            formFindMany.mockResolvedValue([teamForm({ formRetentionGraceUntil: passedDeadline, subscriptions: [] })])

            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).toHaveBeenCalled()
        })

        it("keeps a member's personal responses while their team's payment is retried", async () => {
            formFindMany.mockResolvedValue([
                memberForm({ formRetentionGraceUntil: null, subscriptions: [{ id: "sub-1" }] }),
            ])

            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).not.toHaveBeenCalled()
        })

        it("keeps a member's personal responses inside their team's grace period, and not after it", async () => {
            formFindMany.mockResolvedValue([
                memberForm({ formRetentionGraceUntil: new Date(Date.now() + DAY_MS), subscriptions: [] }),
            ])
            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).not.toHaveBeenCalled()

            formFindMany.mockResolvedValue([memberForm({ formRetentionGraceUntil: passedDeadline, subscriptions: [] })])
            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).toHaveBeenCalled()
        })

        it("looks up subscriptions in dunning or lapsed but not reconciled, for the form's team and the owner's teams", async () => {
            await FormCleanupService.cleanupExpiredSubmissions()

            const select = formFindMany.mock.calls[0]![0].select
            const teamState = {
                formRetentionGraceUntil: true,
                subscriptions: {
                    where: {
                        OR: [
                            {
                                provider: "stripe",
                                status: "past_due",
                                lossNotifiedAt: null,
                                updatedAt: { gt: expect.any(Date) },
                            },
                            {
                                status: { in: ["active", "trialing"] },
                                currentPeriodEnd: { lte: expect.any(Date) },
                            },
                        ],
                    },
                    select: { id: true },
                    take: 1,
                },
            }
            expect(select.organization.select).toEqual(teamState)
            expect(select.user.select.memberships.select.organization.select).toEqual(teamState)
        })
    })

    it("waits for the billing job when referral Plus lapsed but was not handled yet", async () => {
        const lapsed = { referralPlusUntil: new Date(Date.now() - DAY_MS), referralPlusLapseHandledAt: null }
        formFindMany.mockResolvedValue([{ ...personalForm(), user: { ...personalForm().user, ...lapsed } }])
        await FormCleanupService.cleanupExpiredSubmissions()
        expect(submissionDelete).not.toHaveBeenCalled()

        const referralPlusLapseHandledAt = new Date(Date.now() - 16 * DAY_MS)
        formFindMany.mockResolvedValue([
            { ...personalForm(), user: { ...personalForm().user, ...lapsed, referralPlusLapseHandledAt } },
        ])
        await FormCleanupService.cleanupExpiredSubmissions()
        expect(submissionDelete).toHaveBeenCalled()
    })

    it("honors the full fourteen-day personal downgrade grace", async () => {
        formFindMany.mockResolvedValue([personalForm(new Date(Date.now() - 10 * DAY_MS))])

        await FormCleanupService.cleanupExpiredSubmissions()
        expect(submissionDelete).not.toHaveBeenCalled()
    })

    it("fails closed when a personal paid row lapsed before reconciliation", async () => {
        formFindMany.mockResolvedValue([
            {
                ...personalForm(),
                user: {
                    downgradedAt: null,
                    subscriptions: [
                        {
                            currentPeriodEnd: new Date(Date.now() - 2 * DAY_MS),
                            status: "active",
                            provider: "stripe",
                            tier: "plus",
                            lossNotifiedAt: null,
                        },
                    ],
                },
            },
        ])

        await FormCleanupService.cleanupExpiredSubmissions()
        expect(submissionDelete).not.toHaveBeenCalled()
    })

    describe("users in dunning keep their paid retention", () => {
        function dunningForm(opts: {
            downgradedDaysAgo: number
            lossNotifiedAt?: Date | null
            organizationId?: string | null
        }) {
            return {
                ...personalForm(new Date(Date.now() - opts.downgradedDaysAgo * DAY_MS)),
                organizationId: opts.organizationId ?? null,
                organization: opts.organizationId ? { formRetentionGraceUntil: new Date(Date.now() - DAY_MS) } : null,
                user: {
                    downgradedAt: new Date(Date.now() - opts.downgradedDaysAgo * DAY_MS),
                    subscriptions: [
                        {
                            currentPeriodEnd: new Date(Date.now() + 20 * DAY_MS),
                            status: "past_due",
                            provider: "stripe",
                            tier: "plus",
                            lossNotifiedAt: opts.lossNotifiedAt ?? null,
                        },
                    ],
                },
            }
        }

        it("does not purge under free retention while Stripe is still retrying", async () => {
            // 60-day-old response: past Free (30d), within Plus (90d).
            formFindMany.mockResolvedValue([dunningForm({ downgradedDaysAgo: 20 })])

            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).not.toHaveBeenCalled()
        })

        it("applies free retention once the terminal loss is recorded", async () => {
            formFindMany.mockResolvedValue([dunningForm({ downgradedDaysAgo: 20, lossNotifiedAt: new Date() })])

            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).toHaveBeenCalled()
        })

        it("stops protecting a row stuck in past_due beyond the dunning bound", async () => {
            formFindMany.mockResolvedValue([dunningForm({ downgradedDaysAgo: 70 })])

            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).toHaveBeenCalled()
        })

        it("never extends an org form's retention from its creator's personal billing", async () => {
            formFindMany.mockResolvedValue([dunningForm({ downgradedDaysAgo: 20, organizationId: "org-1" })])
            getFormOwnerEntitlements.mockResolvedValue({
                limits: { retentionDays: 30 },
                tiers: { form: "free", drop: "free" },
                subscribed: false,
            })

            await FormCleanupService.cleanupExpiredSubmissions()
            expect(submissionDelete).toHaveBeenCalled()
        })
    })

    it("prunes content-free quota identifiers after ninety days", async () => {
        usageCount.mockResolvedValue(4)
        usageDeleteMany.mockResolvedValue({ count: 4 })

        await expect(FormCleanupService.cleanupOldUsageEvents()).resolves.toEqual({
            found: 4,
            deleted: 4,
            errors: [],
        })
        expect(usageDeleteMany).toHaveBeenCalledWith({
            where: { createdAt: { lt: expect.any(Date) } },
        })
    })
})
