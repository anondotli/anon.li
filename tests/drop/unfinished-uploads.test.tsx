import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { startTransition, use, useState, type ComponentProps } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

interface UploaderProps {
    onUploadComplete: (dropId: string, shareUrl: string) => void
    onDropStarted: (dropId: string) => void
    onDropDiscarded: (dropId: string) => void
}

const mocks = vi.hoisted(() => ({
    refresh: vi.fn(),
    deleteUnfinishedUploadAction: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn() },
    uploader: { current: null as unknown },
    dropList: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("next/navigation", () => {
    const router = { refresh: () => mocks.refresh() }
    return { useRouter: () => router }
})
vi.mock("@/actions/drop", () => ({ deleteUnfinishedUploadAction: mocks.deleteUnfinishedUploadAction }))
vi.mock("@/components/drop/file-uploader", () => ({
    FileUploader: (props: unknown) => {
        mocks.uploader.current = props
        return null
    },
}))
vi.mock("@/components/drop/drop-list", () => ({
    DropList: (props: unknown) => {
        mocks.dropList(props)
        return null
    },
}))

import type { DropData } from "@/actions/drop"
import { DropDashboardClient } from "@/components/drop/dashboard-client"

const GB = 1024 ** 3
const crashed = {
    id: "crashed-upload",
    startedAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    reservedBytes: String(250 * GB),
}
const own = { id: "own-upload", startedAt: new Date().toISOString(), reservedBytes: "1024" }

const drops = [{ id: "finished-drop" }] as DropData[]
const storage = { used: "0", limit: "1024" }

function dashboard(props: Partial<ComponentProps<typeof DropDashboardClient>> = {}) {
    return (
        <DropDashboardClient
            userTier="pro"
            initialDrops={drops}
            initialStorage={storage}
            unfinishedUploads={[crashed]}
            isTeam={false}
            canDeleteUploads
            {...props}
        />
    )
}

const uploader = () => mocks.uploader.current as UploaderProps
const deleteButtons = () => screen.queryAllByRole("button", { name: /^Delete unfinished upload/ })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.refresh.mockReset()
    mocks.deleteUnfinishedUploadAction.mockReset().mockResolvedValue({})
})

afterEach(() => cleanup())

describe("unfinished uploads on the Drops page", () => {
    it("shows what is reserved, since when, and that it may still be running", () => {
        render(dashboard())

        expect(screen.getByText("Unfinished uploads")).toBeTruthy()
        expect(screen.getByText("Drop crashed-...")).toBeTruthy()
        expect(screen.getByText("Started 3 hours ago · 250 GB reserved")).toBeTruthy()
        expect(screen.getByText(/may still be running in another tab or on another device/)).toBeTruthy()
    })

    it("is absent without unfinished uploads and leaves the normal list alone", () => {
        const { rerender } = render(dashboard({ unfinishedUploads: [] }))
        expect(screen.queryByText("Unfinished uploads")).toBeNull()

        rerender(dashboard())
        expect(mocks.dropList).toHaveBeenLastCalledWith(expect.objectContaining({ initialDrops: drops, storage }))
    })

    it("offers no delete to a plain team member", () => {
        render(dashboard({ isTeam: true, canDeleteUploads: false }))

        expect(deleteButtons()).toHaveLength(0)
        expect(screen.getByText(/for a teammate.*until a team admin deletes them/)).toBeTruthy()
    })

    it("deletes after confirmation and reloads the list", async () => {
        render(dashboard())

        fireEvent.click(deleteButtons()[0]!)
        const dialog = await screen.findByRole("alertdialog")
        expect(within(dialog).getByText(/If it is still running .*, that upload will fail/)).toBeTruthy()
        expect(mocks.deleteUnfinishedUploadAction).not.toHaveBeenCalled()
        mocks.refresh.mockClear()

        fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }))
        await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
        expect(mocks.deleteUnfinishedUploadAction).toHaveBeenCalledExactlyOnceWith("crashed-upload")
        expect(mocks.toast.success).toHaveBeenCalledOnce()
    })

    it("shows the reason when the server refuses the delete", async () => {
        mocks.deleteUnfinishedUploadAction.mockResolvedValue({ error: "Insufficient organization role" })
        render(dashboard())

        fireEvent.click(deleteButtons()[0]!)
        fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }))

        await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("Insufficient organization role"))
        expect(mocks.toast.success).not.toHaveBeenCalled()
    })

    it("waits for a fresh list before deleting, and backs off when the upload has finished", async () => {
        // Stands in for the router: a refresh is a transition that suspends until the new list is here.
        let deliver!: (uploads: (typeof crashed)[]) => void
        function Page() {
            const [loading, setLoading] = useState<Promise<(typeof crashed)[]> | null>(null)
            mocks.refresh.mockImplementation(() =>
                startTransition(() => setLoading(new Promise((resolve) => (deliver = resolve)))),
            )
            return dashboard({ unfinishedUploads: loading ? use(loading) : [crashed, own] })
        }
        render(<Page />)

        await act(async () => screen.getByRole("button", { name: "Delete unfinished upload Drop crashed-..." }).click())
        const confirm = within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" })
        expect((confirm as HTMLButtonElement).disabled).toBe(true)

        await act(async () => deliver([own]))
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
        expect(screen.getByText("Drop own-uplo...")).toBeTruthy()
        expect(mocks.deleteUnfinishedUploadAction).not.toHaveBeenCalled()
    })

    it("leaves out the upload this page is running, also right after it finished", () => {
        const { rerender } = render(dashboard({ unfinishedUploads: [] }))
        act(() => uploader().onDropStarted("own-upload"))

        rerender(dashboard({ unfinishedUploads: [own, crashed] }))
        expect(screen.queryByText("Drop own-uplo...")).toBeNull()
        expect(deleteButtons()).toHaveLength(1)

        act(() => uploader().onUploadComplete("own-upload", "https://anon.li/d/own-upload"))
        expect(mocks.refresh).toHaveBeenCalledOnce()
        expect(screen.queryByText("Drop own-uplo...")).toBeNull()
    })

    it("reloads the list after a discarded upload and shows it if it is still there", () => {
        render(dashboard({ unfinishedUploads: [own] }))
        act(() => uploader().onDropStarted("own-upload"))
        expect(screen.queryByText("Unfinished uploads")).toBeNull()

        act(() => uploader().onDropDiscarded("own-upload"))
        expect(mocks.refresh).toHaveBeenCalledOnce()
        expect(deleteButtons()).toHaveLength(1)
    })
})
