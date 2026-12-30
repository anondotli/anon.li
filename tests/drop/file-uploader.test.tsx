import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    upload: {} as Record<string, unknown>,
    selected: [] as File[],
    toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() },
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn() }),
    usePathname: () => "/drop/upload",
}))

vi.mock("@/hooks/use-drop-upload", () => ({
    useDropUpload: () => {
        const [files, setFiles] = useState<File[]>(() => mocks.selected)
        return {
            files,
            setFiles,
            progress: null,
            shareUrl: null,
            dropMeta: null,
            features: { noBranding: false, downloadNotifications: false, customKey: false },
            maxFileSize: 100,
            maxFiles: 5,
            maxExpiry: 3,
            isUploading: false,
            hasPendingFinalization: false,
            upload: vi.fn(),
            cancel: vi.fn(),
            prepareRetry: vi.fn(),
            retryFinalization: vi.fn(),
            reset: vi.fn(),
            ...mocks.upload,
        }
    },
}))

import { FileUploader } from "@/components/drop/file-uploader"
import { FileDropProvider } from "@/components/drop/provider"

function uploader() {
    return (
        <FileDropProvider>
            <FileUploader />
        </FileDropProvider>
    )
}

/** Drop files anywhere on the page, outside the upload box. */
function dropOnPage(...files: File[]) {
    const event = new Event("drop", { bubbles: true, cancelable: true })
    Object.defineProperty(event, "dataTransfer", { value: { files } })
    fireEvent(window, event)
}

const progress = {
    phase: "uploading",
    currentFileIndex: 0,
    totalFiles: 1,
    currentFileName: "a.txt",
    uploadedChunks: 0,
    totalChunks: 1,
}
const finished = { shareUrl: "https://anon.li/d/drop-1#key" }

beforeEach(() => {
    vi.clearAllMocks()
    mocks.upload = {}
    mocks.selected = []
})

afterEach(() => cleanup())

describe("FileUploader", () => {
    it("leaves out empty files, which would make the whole upload fail", async () => {
        render(uploader())

        dropOnPage(new File([], ".gitkeep"), new File(["hello"], "hello.txt"))

        expect(await screen.findByText("hello.txt")).toBeTruthy()
        expect(screen.queryByText(".gitkeep")).toBeNull()
        expect(mocks.toast.warning).toHaveBeenCalledExactlyOnceWith("Skipped 1 empty file: .gitkeep")
    })

    it("adds nothing when every file is empty", async () => {
        render(uploader())

        dropOnPage(...["a", "b", "c", "d"].map((name) => new File([], name)))

        await waitFor(() =>
            expect(mocks.toast.warning).toHaveBeenCalledExactlyOnceWith("Skipped 4 empty files: a, b, c…"),
        )
        expect(screen.queryByRole("button", { name: "Create Drop" })).toBeNull()
    })

    it("refuses files dropped on the page while a drop is uploading", async () => {
        mocks.selected = [new File(["hello"], "a.txt")]
        mocks.upload = { progress, isUploading: true }
        const { rerender } = render(uploader())

        dropOnPage(new File(["later"], "b.txt"))
        await waitFor(() =>
            expect(mocks.toast.error).toHaveBeenCalledExactlyOnceWith(
                "Finish or cancel this drop before adding more files",
            ),
        )

        mocks.upload = finished
        rerender(uploader())
        expect(screen.getByText("1 file • 5 B")).toBeTruthy()
    })

    it("keeps a finished drop's summary when files are dropped on it", async () => {
        mocks.selected = [new File(["hello"], "a.txt")]
        mocks.upload = finished
        render(uploader())

        dropOnPage(new File(["later"], "b.txt"))

        await waitFor(() =>
            expect(mocks.toast.error).toHaveBeenCalledExactlyOnceWith(
                "This drop is already finished. Select New drop, then add your files.",
            ),
        )
        expect(screen.getByText("1 file • 5 B")).toBeTruthy()
    })
})
