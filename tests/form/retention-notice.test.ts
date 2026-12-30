/**
 * Responses a longer plan had kept are deleted only after their owner was
 * emailed, and not before the date in that email. The daily job runs here
 * against an in-memory store with a moving clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Row = { id: string; formId: string; createdAt: Date; attachedDropId: null }
type AuditRow = { action: string; targetId: string; metadata: string; createdAt: Date }

const { store, sendNotice, getOrgAdminEmails, getFormOwnerEntitlements } = vi.hoisted(() => ({
    store: { submissions: [] as Row[], audit: [] as AuditRow[], form: {} as Record<string, unknown> },
    sendNotice: vi.fn(),
    getOrgAdminEmails: vi.fn(),
    getFormOwnerEntitlements: vi.fn(),
}))

vi.mock("@/lib/prisma", () => {
    type Page = {
        createdAt?: { lt: Date }
        AND?: [{ createdAt: { lt: Date } }, { OR: [unknown, { id: { gt: string } }] }]
    }
    const byAge = (a: Row, b: Row) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)
    return {
        prisma: {
            formSubmission: {
                findMany: async ({ where, take }: { where: Page; take: number }) => {
                    const cutoff = (where.createdAt ?? where.AND![0].createdAt).lt
                    const sorted = store.submissions.filter((s) => s.createdAt < cutoff).sort(byAge)
                    // Submission ids sort like their age, so the id alone is the cursor.
                    const after = where.AND?.[1].OR[1].id.gt ?? ""
                    return sorted.filter((s) => s.id > after).slice(0, take)
                },
                count: async ({ where }: { where: { createdAt: { lt: Date } } }) =>
                    store.submissions.filter((s) => s.createdAt < where.createdAt.lt).length,
                delete: async ({ where }: { where: { id: string } }) => {
                    store.submissions = store.submissions.filter((s) => s.id !== where.id)
                },
            },
            form: { findMany: async () => [store.form] },
            auditLog: {
                findMany: async ({ where }: { where: { targetId: string; createdAt: { gt: Date } } }) =>
                    store.audit
                        .filter((row) => row.targetId === where.targetId && row.createdAt > where.createdAt.gt)
                        .reverse(),
                create: async ({ data }: { data: Omit<AuditRow, "createdAt"> }) => {
                    store.audit.push({ ...data, createdAt: new Date() })
                },
            },
        },
    }
})
vi.mock("@/lib/email/send", () => ({ sendFormRetentionNoticeEmail: sendNotice }))
vi.mock("@/lib/data/organization", () => ({ getOrgAdminEmails }))
vi.mock("@/lib/services/form/entitlements", () => ({ getFormOwnerEntitlements }))
vi.mock("@/lib/services/drop/service", () => ({ DropService: { deleteDrop: vi.fn() } }))
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}))

import { prisma } from "@/lib/prisma"
import { FormCleanupService } from "@/lib/services/form/cleanup"
import { recordRetentionCut, recordRetentionNotice } from "@/lib/services/form/retention-notice"

const DAY_MS = 24 * 60 * 60 * 1000
const START = new Date("2026-12-01T01:00:00Z")
const owner = { userId: "user-1", organizationId: null }
const pro = { product: "form", tier: "pro" }
const plus = { product: "form", tier: "plus" }

function days(count: number): Date {
    return new Date(Date.now() + count * DAY_MS)
}

/** One response per given age in days, oldest first. */
function receive(...ages: number[]) {
    store.submissions = [...ages]
        .sort((a, b) => b - a)
        .map((age, index) => ({
            id: String(index).padStart(5, "0"),
            formId: "form-1",
            createdAt: days(-age),
            attachedDropId: null,
        }))
}

function setRetention(retentionDays: number) {
    getFormOwnerEntitlements.mockResolvedValue({ limits: { retentionDays }, subscribed: true })
}

function setUser(state: Record<string, unknown> = {}) {
    store.form = {
        id: "form-1",
        userId: "user-1",
        organizationId: null,
        organization: null,
        user: { email: "owner@example.com", downgradedAt: null, subscriptions: [], memberships: [], ...state },
    }
}

/** Runs the daily job now and then once a day, up to the given number of days ahead. */
async function runDaily(count: number) {
    for (let day = 0; day < count; day++) {
        await FormCleanupService.cleanupExpiredSubmissions()
        vi.setSystemTime(days(1))
    }
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ now: START, toFake: ["Date"] })
    store.audit = []
    setUser()
    sendNotice.mockResolvedValue({ success: true })
})

afterEach(() => {
    vi.useRealTimers()
})

describe("a plan change that shortens Form retention", () => {
    it("emails the owner once and deletes nothing for fourteen days", async () => {
        receive(200, 100, 91, 80, 10)
        await recordRetentionCut(prisma, owner, pro, plus)
        setRetention(90)

        await runDaily(1)
        expect(sendNotice).toHaveBeenCalledExactlyOnceWith("owner@example.com", {
            // The 80-day-old one is past the limit by then too.
            responses: 4,
            retentionDays: 90,
            deleteFrom: new Date(START.getTime() + 14 * DAY_MS),
            team: false,
        })

        await runDaily(13)
        expect(store.submissions).toHaveLength(5)

        await runDaily(1)
        expect(store.submissions).toHaveLength(1)
        await runDaily(10)
        expect(sendNotice).toHaveBeenCalledTimes(1)
    })

    it("covers a response only a day past the new limit, which looks like routine expiry", async () => {
        receive(90.5)
        await recordRetentionCut(prisma, owner, pro, plus)
        setRetention(90)

        await runDaily(14)

        expect(sendNotice).toHaveBeenCalledTimes(1)
        expect(store.submissions).toHaveLength(1)
    })

    it("does not start the fourteen days again when the same event is delivered twice", async () => {
        receive(200)
        await recordRetentionCut(prisma, owner, pro, plus)
        setRetention(90)
        await runDaily(5)

        // The row already has the new plan by then.
        await recordRetentionCut(prisma, owner, plus, plus)
        await runDaily(10)

        expect(sendNotice).toHaveBeenCalledTimes(1)
        expect(store.submissions).toHaveLength(0)
    })

    it("is called off by an upgrade, and a later change gets its own notice", async () => {
        receive(200)
        await recordRetentionCut(prisma, owner, pro, plus)
        setRetention(90)
        await runDaily(5)

        setRetention(365)
        await runDaily(12)
        expect(store.submissions).toHaveLength(1)

        await recordRetentionCut(prisma, owner, pro, plus)
        setRetention(90)
        await runDaily(14)
        expect(sendNotice).toHaveBeenCalledTimes(2)
        expect(store.submissions).toHaveLength(1)
        await runDaily(1)
        expect(store.submissions).toHaveLength(0)
    })

    it("is announced again after an upgrade to a plan between the old and the new one", async () => {
        receive(200, 100, 40)
        await recordRetentionCut(prisma, owner, pro, { product: "alias", tier: "plus" })
        setRetention(30)
        await runDaily(2)
        expect(sendNotice).toHaveBeenCalledTimes(1)

        // The owner follows the email's advice, but 90 days is still less than Pro kept.
        setRetention(90)
        await runDaily(14)
        expect(sendNotice).toHaveBeenCalledTimes(2)
        expect(sendNotice).toHaveBeenLastCalledWith("owner@example.com", expect.objectContaining({ retentionDays: 90 }))
        expect(store.submissions).toHaveLength(3)
        await runDaily(1)
        expect(store.submissions).toHaveLength(1)
    })

    it("does not reuse an old notice when a longer plan ran in between", async () => {
        receive(200)
        await recordRetentionCut(prisma, owner, pro, plus)
        setRetention(90)
        await runDaily(1)
        setRetention(365)
        await runDaily(16)

        // Pro moves to a plan without Form, while a referral reward still keeps 90 days.
        await recordRetentionCut(prisma, owner, pro, { product: "alias", tier: "plus" })
        setRetention(90)
        await runDaily(14)
        expect(sendNotice).toHaveBeenCalledTimes(2)
        expect(store.submissions).toHaveLength(1)
    })

    it("deletes nothing until the email could be sent", async () => {
        // More than one batch, so later ones hold only responses near the limit.
        receive(...Array.from({ length: 250 }, (_, index) => 90.5 + index / 10))
        await recordRetentionCut(prisma, owner, pro, plus)
        setRetention(90)
        sendNotice.mockResolvedValue({ success: false, error: new Error("resend down") })

        await runDaily(20)
        expect(sendNotice).toHaveBeenCalledTimes(20)
        expect(store.submissions).toHaveLength(250)

        sendNotice.mockResolvedValue({ success: true })
        await runDaily(14)
        expect(store.submissions).toHaveLength(250)
        await runDaily(1)
        expect(store.submissions).toHaveLength(0)
        expect(sendNotice).toHaveBeenCalledTimes(21)
    })

    it("is noticed from the responses alone when no plan change was recorded", async () => {
        receive(200, 90.5)
        setRetention(90)

        await runDaily(14)
        expect(sendNotice).toHaveBeenCalledTimes(1)
        expect(store.submissions).toHaveLength(2)
        await runDaily(1)
        expect(store.submissions).toHaveLength(0)
    })
})

describe("plans that ended", () => {
    it("announces a lapse of referral Plus, which billing does not email about", async () => {
        receive(60, 31)
        setUser({ downgradedAt: START, referralPlusUntil: days(-1), referralPlusLapseHandledAt: START })
        setRetention(30)

        await runDaily(14)
        expect(sendNotice).toHaveBeenCalledExactlyOnceWith(
            "owner@example.com",
            expect.objectContaining({ responses: 2, retentionDays: 30 }),
        )
        expect(store.submissions).toHaveLength(2)
        await runDaily(1)
        expect(store.submissions).toHaveLength(0)
    })

    it("sends no second email when the one about the ended plan already gave the date", async () => {
        receive(200)
        setUser({ downgradedAt: START })
        setRetention(30)
        await recordRetentionNotice(owner, 30, days(14))

        await runDaily(14)
        expect(store.submissions).toHaveLength(1)
        await runDaily(1)
        expect(store.submissions).toHaveLength(0)
        expect(sendNotice).not.toHaveBeenCalled()
    })

    it("says nothing while the payment is being retried and the paid retention still applies", async () => {
        receive(85)
        const subscription = { status: "past_due", provider: "stripe", tier: "plus", lossNotifiedAt: null }
        setUser({ downgradedAt: START, subscriptions: [{ ...subscription, currentPeriodEnd: days(20) }] })
        setRetention(30)

        await runDaily(4)
        expect(sendNotice).not.toHaveBeenCalled()
        expect(store.submissions).toHaveLength(1)
    })

    it("tells a team's admins when no email about the end of its plan went out", async () => {
        receive(200)
        store.form = {
            id: "form-1",
            userId: "user-1",
            organizationId: "org-1",
            organization: { formRetentionGraceUntil: days(-1), subscriptions: [] },
            user: { email: "member@example.com", downgradedAt: null, subscriptions: [], memberships: [] },
        }
        getOrgAdminEmails.mockResolvedValue(["one@example.com", "two@example.com"])
        setRetention(30)

        await runDaily(14)
        expect(sendNotice.mock.calls.map(([email, details]) => [email, details.team])).toEqual([
            ["one@example.com", true],
            ["two@example.com", true],
        ])
        expect(store.submissions).toHaveLength(1)
        await runDaily(1)
        expect(store.submissions).toHaveLength(0)
    })
})

it("deletes responses that reach the limit of an unchanged plan without an email", async () => {
    receive(30.9, 30.2, 29.5, 10)
    setRetention(30)

    await runDaily(1)
    expect(store.submissions).toHaveLength(2)
    await runDaily(25)
    expect(store.submissions).toHaveLength(0)
    expect(sendNotice).not.toHaveBeenCalled()
})
