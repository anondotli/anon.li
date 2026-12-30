/**
 * An admin action can reject instead of returning an error: the server
 * restarts, or the tab was opened before a deploy. The admin must be told, and
 * the button must work again.
 */
import { act, fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    toast: { success: vi.fn(), error: vi.fn() },
    updateReport: vi.fn(),
    deleteAlias: vi.fn(),
    processDeletionRequest: vi.fn(),
    cleanupOrphanedFiles: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/actions/admin", () => ({
    updateReport: mocks.updateReport,
    deleteAlias: mocks.deleteAlias,
    processDeletionRequest: mocks.processDeletionRequest,
    cleanupOrphanedFiles: mocks.cleanupOrphanedFiles,
}))

import { DeletionTable } from "@/app/(admin)/admin/maintenance/deletion/deletion-table"
import { StorageTable } from "@/app/(admin)/admin/maintenance/storage/storage-table"
import { AliasTable } from "@/components/admin/alias-table"
import { ReportReviewPage } from "@/components/admin/report-review-page"

const now = new Date()
const paging = { total: 1, page: 1, totalPages: 1, search: "" }

async function click(name: string) {
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name }))
    })
}

function expectEnabled(name: string) {
    expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(false)
}

describe("admin actions that reject", () => {
    it("reports a review that could not be saved", async () => {
        mocks.updateReport.mockRejectedValueOnce(new Error("fetch failed"))
        render(
            <ReportReviewPage
                data={{
                    report: {
                        id: "report_1",
                        serviceType: "drop",
                        resourceId: "drop_1",
                        reason: "malware",
                        description: "Bad file",
                        contactEmail: null,
                        decryptionKey: null,
                        reporterIp: "0123456789abcdef0123",
                        status: "pending",
                        reviewNotes: null,
                        actionTaken: null,
                        createdAt: now,
                        reviewedAt: null,
                        reviewedBy: null,
                    },
                    drop: null,
                    previousReports: { count: 0, recent: [] },
                }}
            />,
        )

        await click("Save Review")

        expect(mocks.toast.error).toHaveBeenCalledWith(
            "Failed to save the review. Reload the page to check the report before you try again.",
        )
        expectEnabled("Save Review")
    })

    it("reports an alias that could not be deleted", async () => {
        mocks.deleteAlias.mockRejectedValueOnce(new Error("fetch failed"))
        render(
            <AliasTable
                {...paging}
                filter="all"
                aliases={[
                    {
                        id: "alias_1",
                        email: "team@anon.li",
                        active: true,
                        emailsReceived: 0,
                        emailsBlocked: 0,
                        lastEmailAt: null,
                        scheduledForRemovalAt: null,
                        createdAt: now,
                        user: null,
                        recipients: [],
                    },
                ]}
            />,
        )

        await click("Delete alias")
        await click("Delete Alias")
        expect(mocks.toast.error).toHaveBeenCalledWith(
            "Failed to delete alias. Reload the page to check before you try again.",
        )

        // The confirm button is usable the next time the dialog opens.
        await click("Delete alias")
        expectEnabled("Delete Alias")
    })

    it("reports a deletion retry that failed", async () => {
        mocks.processDeletionRequest.mockRejectedValueOnce(new Error("fetch failed"))
        render(
            <DeletionTable
                {...paging}
                status="all"
                requests={[
                    {
                        id: "request_1",
                        userId: "user_1",
                        status: "pending",
                        sessionsDeleted: true,
                        aliasesDeleted: false,
                        domainsDeleted: false,
                        dropsDeleted: false,
                        storageDeleted: false,
                        failedStorageKeys: null,
                        failedStorageKeyCount: null,
                        requestedAt: now,
                        completedAt: null,
                        user: { id: "user_1", email: "someone@example.com", name: null, isAdmin: false },
                    },
                ]}
            />,
        )

        await click("Retry")
        // The open dialog hides the table, so this is its confirm button.
        await click("Retry")
        expect(mocks.toast.error).toHaveBeenCalledWith(
            "Failed to retry the deletion. Reload the page to check its status before you try again.",
        )

        await click("Retry")
        expectEnabled("Retry")
    })

    it("reports a storage cleanup that failed", async () => {
        mocks.cleanupOrphanedFiles.mockRejectedValueOnce(new Error("fetch failed"))
        render(
            <StorageTable
                orphanedFiles={[{ id: "orphan_1", createdAt: now }]}
                oldestCreatedAt={now}
                total={1}
                page={1}
                totalPages={1}
            />,
        )

        await click("Retry Cleanup")
        await click("Retry Cleanup")
        expect(mocks.toast.error).toHaveBeenCalledWith("Cleanup failed. Reload the page to see which files are left.")

        await click("Retry Cleanup")
        expectEnabled("Retry Cleanup")
    })
})
