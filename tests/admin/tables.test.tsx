import { fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ push: vi.fn(), params: new URLSearchParams() }))

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push, refresh: vi.fn() }),
    useSearchParams: () => mocks.params,
}))

import { DataTable } from "@/components/admin/data-table"
import { ReportTable } from "@/components/admin/report-table"
import { UserTable } from "@/components/admin/user-table"

interface Row {
    id: string
}

function renderTable(props: Partial<ComponentProps<typeof DataTable<Row>>>) {
    return render(
        <DataTable<Row>
            data={[]}
            columns={[{ header: "ID", accessor: "id" }]}
            total={0}
            page={1}
            totalPages={0}
            basePath="/admin/things"
            emptyMessage="No things found"
            rowKey={(row) => row.id}
            {...props}
        />,
    )
}

beforeEach(() => {
    mocks.params = new URLSearchParams()
})

describe("a page number past the end", () => {
    it("links the data table to the last page and keeps the filters", () => {
        mocks.params = new URLSearchParams("search=abc&page=5")
        renderTable({ total: 100, page: 4, totalPages: 4 })

        expect(screen.queryByText("No things found")).toBeNull()
        fireEvent.click(screen.getByRole("button", { name: "Go to the last page" }))
        expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/admin/things?search=abc&page=4")
    })

    it("offers the way back when a single page is left", () => {
        mocks.params = new URLSearchParams("page=2")
        renderTable({ total: 25, page: 1, totalPages: 1 })

        fireEvent.click(screen.getByRole("button", { name: "Go to the last page" }))
        expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/admin/things?page=1")
    })

    it("does the same in the report table", () => {
        mocks.params = new URLSearchParams("status=all&page=3")
        render(<ReportTable reports={[]} total={30} page={2} totalPages={2} status="all" serviceType="all" />)

        expect(screen.queryByText("No reports found")).toBeNull()
        fireEvent.click(screen.getByRole("button", { name: "Go to the last page" }))
        expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/admin/reports?status=all&page=2")
    })
})

describe("a list without results", () => {
    it("shows the empty message only", () => {
        renderTable({})

        expect(screen.getByText("No things found")).toBeTruthy()
        expect(screen.queryByRole("button", { name: "Go to the last page" })).toBeNull()
    })
})

describe("pagination", () => {
    it("moves one page at a time", () => {
        renderTable({ data: [{ id: "a" }], total: 60, page: 2, totalPages: 3 })

        expect(screen.getByText("Page 2 of 3")).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "Next" }))
        fireEvent.click(screen.getByRole("button", { name: "Previous" }))
        expect(mocks.push.mock.calls).toEqual([["/admin/things?page=3"], ["/admin/things?page=1"]])
    })
})

describe("UserTable plan column", () => {
    const user = {
        id: "user_1",
        email: "someone@example.com",
        name: null,
        isAdmin: false,
        banned: false,
        banAliasCreation: false,
        banFileUpload: false,
        banReason: null,
        tosViolations: 0,
        twoFactorEnabled: false,
        storageUsed: "0",
        storageLimit: "0",
        createdAt: new Date(),
        updatedAt: new Date(),
        primarySubscription: null,
        deletionRequest: null,
        security: null,
        _count: { aliases: 0, drops: 0, recipients: 0, domains: 0, apiKeys: 0 },
    }

    it("shows no provider for a user without a subscription", () => {
        // The column still holds "stripe" for people who never paid.
        const row = { ...user, paymentMethod: "stripe" }
        render(<UserTable users={[row]} total={1} page={1} totalPages={1} search="" filter="all" />)

        expect(screen.getByText("none")).toBeTruthy()
        expect(screen.queryByText("stripe")).toBeNull()
    })
})
