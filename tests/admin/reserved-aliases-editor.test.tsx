import { act, fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    toast: { success: vi.fn(), error: vi.fn() },
    getReservedAliases: vi.fn(),
    updateReservedAliases: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@/actions/admin", () => ({
    getReservedAliases: mocks.getReservedAliases,
    updateReservedAliases: mocks.updateReservedAliases,
}))

import { ReservedAliasesEditor } from "@/app/(admin)/admin/settings/reserved-aliases-editor"

/** The editor replaces the whole stored list when it saves. */
function expectNoEditor() {
    expect(screen.queryByRole("textbox")).toBeNull()
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull()
    expect(screen.queryByText("No reserved aliases")).toBeNull()
}

describe("ReservedAliasesEditor", () => {
    it.each([
        ["returns an error", () => mocks.getReservedAliases.mockResolvedValueOnce({ error: "Operation failed" })],
        ["throws", () => mocks.getReservedAliases.mockRejectedValueOnce(new Error("fetch failed"))],
    ])("does not open without the stored list when loading %s", async (_case, failFirstLoad) => {
        failFirstLoad()
        mocks.getReservedAliases.mockResolvedValueOnce({ success: true, data: ["abuse", "postmaster"] })
        await act(async () => {
            render(<ReservedAliasesEditor />)
        })

        expect(screen.getByRole("alert").textContent).toContain("Couldn't load the reserved aliases")
        expectNoEditor()

        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Retry" }))
        })

        expect(mocks.getReservedAliases).toHaveBeenCalledTimes(2)
        expect(screen.queryByRole("alert")).toBeNull()
        expect(screen.getByText("abuse")).toBeTruthy()
        expect(screen.getByText("postmaster")).toBeTruthy()
    })

    it("names the button that removes an alias", async () => {
        mocks.getReservedAliases.mockResolvedValueOnce({ success: true, data: ["abuse", "postmaster"] })
        mocks.updateReservedAliases.mockResolvedValueOnce({ success: true, data: ["postmaster"] })
        await act(async () => {
            render(<ReservedAliasesEditor />)
        })

        fireEvent.click(screen.getByRole("button", { name: "Remove abuse" }))
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Save Changes" }))
        })

        expect(mocks.updateReservedAliases).toHaveBeenCalledExactlyOnceWith(["postmaster"])
    })
})
