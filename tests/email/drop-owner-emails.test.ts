/**
 * DropService owner/recipient email side effects: download notifications,
 * the limit-reached email race guard, and the recipient "shared" sender name.
 */

import { describe, it, expect, vi, beforeEach } from "vitest"

const {
    txn,
    executeRaw,
    dropFindUnique,
    dropUpdate,
    userFindUnique,
    recipientCreate,
    sendDropAccessedEmail,
    sendDownloadLimitReachedEmail,
    sendDropSharedEmail,
    after,
} = vi.hoisted(() => ({
    txn: vi.fn(),
    executeRaw: vi.fn(),
    dropFindUnique: vi.fn(),
    dropUpdate: vi.fn(),
    userFindUnique: vi.fn(),
    recipientCreate: vi.fn(),
    sendDropAccessedEmail: vi.fn(),
    sendDownloadLimitReachedEmail: vi.fn(),
    sendDropSharedEmail: vi.fn(),
    after: vi.fn(),
}))

vi.mock("next/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("next/server")>()),
    after,
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        $transaction: txn,
        $executeRaw: executeRaw,
        drop: { findUnique: dropFindUnique, update: dropUpdate },
        user: { findUnique: userFindUnique },
        dropRecipient: { create: recipientCreate },
    },
}))

vi.mock("@/lib/email/send", () => ({
    sendDropAccessedEmail,
    sendDownloadLimitReachedEmail,
    sendDropSharedEmail,
}))

import { personalScope } from "@/lib/auth/ownership"
import { DropService } from "@/lib/services/drop/service"

function committedDrop(overrides: Record<string, unknown> = {}) {
    return {
        id: "drop-1",
        userId: "user-1",
        notifyOnDownload: true,
        notificationsSent: 0,
        downloads: 1,
        maxDownloads: null,
        user: { email: "owner@example.com" },
        ...overrides,
    }
}

beforeEach(() => {
    vi.clearAllMocks()
    // Outside a request, after() throws and the emails are sent right away.
    after.mockImplementation(() => {
        throw new Error("`after` was called outside a request scope")
    })
    // Interactive transaction: the global counter UPDATE succeeds.
    txn.mockImplementation(async (arg: unknown) => {
        if (typeof arg === "function") {
            return (arg as (tx: { $executeRaw: () => Promise<number> }) => Promise<boolean>)({
                $executeRaw: async () => 1,
            })
        }
        return Promise.all(arg as Promise<unknown>[])
    })
    sendDropAccessedEmail.mockResolvedValue({ success: true })
    sendDownloadLimitReachedEmail.mockResolvedValue({ success: true })
    sendDropSharedEmail.mockResolvedValue({ success: true })
})

describe("download notification", () => {
    it("notifies the owner and counts a delivered notification", async () => {
        dropFindUnique.mockResolvedValue(committedDrop())

        await expect(DropService.consumeDownload("drop-1")).resolves.toBe(true)

        expect(sendDropAccessedEmail).toHaveBeenCalledExactlyOnceWith("owner@example.com", 1)
        expect(dropUpdate).toHaveBeenCalledWith({
            where: { id: "drop-1" },
            data: { notificationsSent: { increment: 1 } },
        })
    })

    it("does not count a notification whose send failed", async () => {
        dropFindUnique.mockResolvedValue(committedDrop())
        sendDropAccessedEmail.mockResolvedValue({ success: false, error: new Error("resend down") })

        await expect(DropService.consumeDownload("drop-1")).resolves.toBe(true)

        expect(sendDropAccessedEmail).toHaveBeenCalledTimes(1)
        expect(dropUpdate).not.toHaveBeenCalled()
    })
})

describe("during a download request", () => {
    it("answers before the emails are sent, with the limit already enforced", async () => {
        const scheduled: (() => Promise<void>)[] = []
        after.mockImplementation((task: () => Promise<void>) => scheduled.push(task))
        dropFindUnique.mockResolvedValue(committedDrop({ downloads: 3, maxDownloads: 3 }))
        executeRaw.mockResolvedValue(1)

        await expect(DropService.consumeDownload("drop-1")).resolves.toBe(true)

        expect(executeRaw).toHaveBeenCalledTimes(1)
        expect(sendDropAccessedEmail).not.toHaveBeenCalled()
        expect(sendDownloadLimitReachedEmail).not.toHaveBeenCalled()

        expect(scheduled).toHaveLength(1)
        await scheduled[0]!()
        expect(sendDropAccessedEmail).toHaveBeenCalledExactlyOnceWith("owner@example.com", 3)
        expect(sendDownloadLimitReachedEmail).toHaveBeenCalledExactlyOnceWith("owner@example.com", 3)
        expect(dropUpdate).toHaveBeenCalledTimes(1)
    })
})

describe("download limit reached", () => {
    const limitDrop = committedDrop({ notifyOnDownload: false, downloads: 3, maxDownloads: 3 })

    it("emails the owner when this request's guarded soft-delete won", async () => {
        dropFindUnique.mockResolvedValue(limitDrop)
        executeRaw.mockResolvedValue(1)

        await DropService.consumeDownload("drop-1")

        expect(sendDownloadLimitReachedEmail).toHaveBeenCalledWith("owner@example.com", 3)
    })

    it("does not email when a concurrent request already soft-deleted the drop", async () => {
        dropFindUnique.mockResolvedValue(limitDrop)
        executeRaw.mockResolvedValue(0)

        await DropService.consumeDownload("drop-1")

        expect(executeRaw).toHaveBeenCalledTimes(1)
        expect(sendDownloadLimitReachedEmail).not.toHaveBeenCalled()
    })
})

describe("recipient shared email sender name", () => {
    const plusUser = {
        referralPlusUntil: null,
        subscriptions: [
            { status: "active", product: "drop", tier: "plus", currentPeriodEnd: new Date(Date.now() + 86_400_000) },
        ],
    }

    beforeEach(() => {
        dropFindUnique.mockResolvedValue({
            id: "drop-1",
            userId: "user-1",
            organizationId: null,
            customKey: false,
            restrictToRecipients: false,
            uploadComplete: true,
            uploadTokens: [],
        })
        recipientCreate.mockImplementation(async ({ data }: { data: { email: string } }) => ({
            id: `rec-${data.email}`,
            email: data.email,
            label: null,
        }))
    })

    it("never exposes the owner's login email when they have no display name", async () => {
        // The sender lookup selects only `name`; leak the email anyway so the
        // test proves the service never reads it.
        userFindUnique.mockImplementation(async ({ select }: { select?: Record<string, boolean> }) =>
            select?.name ? { name: null, email: "owner@example.com" } : plusUser,
        )

        await DropService.addRecipients(personalScope("user-1"), "drop-1", [{ email: "r@example.com" }], {
            notify: true,
        })

        expect(sendDropSharedEmail).toHaveBeenCalledTimes(1)
        expect(sendDropSharedEmail.mock.calls[0]?.[2]).toBe("An anon.li user")
        expect(JSON.stringify(sendDropSharedEmail.mock.calls[0])).not.toContain("owner@example.com")
    })

    it("uses the owner's display name when set", async () => {
        userFindUnique.mockImplementation(async ({ select }: { select?: Record<string, boolean> }) =>
            select?.name ? { name: "Alice" } : plusUser,
        )

        await DropService.addRecipients(personalScope("user-1"), "drop-1", [{ email: "r@example.com" }], {
            notify: true,
        })

        expect(sendDropSharedEmail.mock.calls[0]?.[2]).toBe("Alice")
    })
})
