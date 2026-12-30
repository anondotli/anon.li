import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    createGuestDrop: vi.fn(),
    addFileToGuestDrop: vi.fn(),
    finishGuestDrop: vi.fn(),
    abortGuestFileUpload: vi.fn(),
    createDrop: vi.fn(),
    addFileToDrop: vi.fn(),
    uploadChunk: vi.fn(),
    finishDrop: vi.fn(),
    createEncryptionContext: vi.fn(),
    generateFileIv: vi.fn(),
    base64UrlToArrayBuffer: vi.fn(),
    encryptFilename: vi.fn(),
    encryptMessage: vi.fn(),
    encryptChunk: vi.fn(),
    encryptKeyWithPassword: vi.fn(),
    wrapDropKey: vi.fn(),
    wrapDropKeyForOrg: vi.fn(),
    extractStoredKeyMaterial: vi.fn(),
    fetch: vi.fn(),
    vault: {
        current: null as null | {
            status: "unlocked"
            vaultGeneration: number
            vaultId: string
            wrapDropKey: ReturnType<typeof vi.fn>
            wrapDropKeyForOrg: ReturnType<typeof vi.fn>
        },
    },
    activeOrganization: { current: null as null | { id: string } },
    onComplete: vi.fn(),
    toastError: vi.fn(),
    toastSuccess: vi.fn(),
}))

vi.mock("sonner", () => ({
    toast: {
        error: mocks.toastError,
        success: mocks.toastSuccess,
        info: vi.fn(),
    },
}))

vi.mock("@/lib/drop/guest-actions", () => ({
    createGuestDrop: mocks.createGuestDrop,
    addFileToGuestDrop: mocks.addFileToGuestDrop,
    finishGuestDrop: mocks.finishGuestDrop,
    abortGuestFileUpload: mocks.abortGuestFileUpload,
}))

vi.mock("@/lib/drop/actions.client", () => ({
    createDrop: mocks.createDrop,
    addFileToDrop: mocks.addFileToDrop,
    uploadChunk: mocks.uploadChunk,
    finishDrop: mocks.finishDrop,
    UpgradeRequiredClientError: class UpgradeRequiredClientError extends Error {
        details = {}
    },
}))

vi.mock("@/lib/crypto/service.client", () => ({
    calculateEncryptedSize: (size: number) => size + 16,
    CryptoConfig: {
        getChunkParams: (size: number) => ({ chunkSize: size, chunkCount: 1 }),
        getConcurrency: () => 1,
    },
    cryptoService: {
        createEncryptionContext: mocks.createEncryptionContext,
        generateFileIv: mocks.generateFileIv,
        base64UrlToArrayBuffer: mocks.base64UrlToArrayBuffer,
        encryptFilename: mocks.encryptFilename,
        encryptMessage: mocks.encryptMessage,
        encryptChunk: mocks.encryptChunk,
        encryptKeyWithPassword: mocks.encryptKeyWithPassword,
    },
}))

vi.mock("@/components/vault/vault-provider", () => ({
    useOptionalVault: () => mocks.vault.current,
}))

vi.mock("@/lib/auth/client", () => ({
    authClient: {
        useActiveOrganization: () => ({ data: mocks.activeOrganization.current }),
    },
}))

vi.mock("@/lib/vault/crypto", () => ({
    extractStoredKeyMaterial: mocks.extractStoredKeyMaterial,
}))

vi.mock("@/lib/analytics/events", () => ({
    analytics: {
        dropUploadStarted: vi.fn(),
        dropUploadCompleted: vi.fn(),
    },
}))

import { useDropUpload } from "@/hooks/use-drop-upload"

function unlockVault() {
    mocks.vault.current = {
        status: "unlocked",
        vaultGeneration: 7,
        vaultId: "vault-1",
        wrapDropKey: mocks.wrapDropKey,
        wrapDropKeyForOrg: mocks.wrapDropKeyForOrg,
    }
}

function dropDeletes() {
    return mocks.fetch.mock.calls.filter(
        ([url, init]) => url === "/api/v1/drop/auth-drop-1" && (init as RequestInit | undefined)?.method === "DELETE",
    )
}

describe("useDropUpload abandoned-upload cleanup", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubGlobal("fetch", mocks.fetch)
        mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }))
        unlockVault()
        mocks.activeOrganization.current = null
        mocks.createEncryptionContext.mockResolvedValue({
            keyString: "share-key",
            dropIvString: "drop-iv",
            key: {},
            dropIv: new Uint8Array(12),
        })
        mocks.generateFileIv.mockReturnValue("file-iv")
        mocks.base64UrlToArrayBuffer.mockReturnValue(new ArrayBuffer(12))
        mocks.encryptFilename.mockResolvedValue("encrypted-name")
        mocks.encryptChunk.mockResolvedValue(new ArrayBuffer(21))
        mocks.extractStoredKeyMaterial.mockReturnValue("owner-key-material")
        mocks.wrapDropKey.mockResolvedValue("wrapped-owner-key")
        mocks.createDrop.mockResolvedValue({ dropId: "auth-drop-1", expiresAt: null })
        mocks.addFileToDrop.mockResolvedValue({
            fileId: "auth-file-1",
            s3UploadId: "auth-multipart-1",
            uploadUrls: { 1: "https://r2.example/auth-part-1" },
        })
        mocks.uploadChunk.mockResolvedValue("etag-1")
        mocks.finishDrop.mockResolvedValue(undefined)
    })

    afterEach(() => {
        cleanup()
        vi.unstubAllGlobals()
    })

    it("deletes the empty drop when an upload fails before finalization", async () => {
        mocks.uploadChunk.mockRejectedValueOnce(new Error("R2 unreachable"))
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        await act(async () => {
            await result.current.upload()
        })

        await waitFor(() => expect(dropDeletes()).toHaveLength(1))
        expect(result.current.progress?.phase).toBe("error")
        expect(mocks.finishDrop).not.toHaveBeenCalled()
    })

    it("falls back to aborting each file when the drop delete is refused", async () => {
        mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) =>
            url === "/api/v1/drop/auth-drop-1" && init?.method === "DELETE"
                ? new Response(JSON.stringify({ error: { message: "Forbidden" } }), { status: 403 })
                : new Response(JSON.stringify({ success: true }), { status: 200 }),
        )
        mocks.uploadChunk.mockRejectedValueOnce(new Error("R2 unreachable"))
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        await act(async () => {
            await result.current.upload()
        })

        await waitFor(() =>
            expect(mocks.fetch).toHaveBeenCalledWith(
                "/api/v1/drop/auth-drop-1/file/auth-file-1",
                expect.objectContaining({
                    method: "DELETE",
                    body: JSON.stringify({ upload_id: "auth-multipart-1" }),
                }),
            ),
        )
        expect(dropDeletes()).toHaveLength(1)
    })

    it("deletes a drop whose createDrop returned after the user cancelled", async () => {
        let resolveCreate!: (value: { dropId: string; expiresAt: null }) => void
        mocks.createDrop.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveCreate = resolve
                }),
        )
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        let uploading!: Promise<void>
        act(() => {
            uploading = result.current.upload()
        })
        await waitFor(() => expect(mocks.createDrop).toHaveBeenCalled())

        await act(async () => {
            await result.current.cancel()
        })
        // cancel() could not know the drop id yet.
        expect(dropDeletes()).toHaveLength(0)

        await act(async () => {
            resolveCreate({ dropId: "auth-drop-1", expiresAt: null })
            await uploading
        })

        await waitFor(() => expect(dropDeletes()).toHaveLength(1))
        expect(mocks.addFileToDrop).not.toHaveBeenCalled()
    })

    it("keeps the progress of a new upload when the cancelled one's createDrop returns late", async () => {
        const created: ((value: { dropId: string; expiresAt: null }) => void)[] = []
        mocks.createDrop.mockImplementation(() => new Promise((resolve) => created.push(resolve)))
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        let first!: Promise<void>
        act(() => {
            first = result.current.upload()
        })
        await waitFor(() => expect(created).toHaveLength(1))
        await act(async () => {
            await result.current.cancel()
        })

        let second!: Promise<void>
        act(() => {
            second = result.current.upload()
        })
        await waitFor(() => expect(created).toHaveLength(2))
        await act(async () => {
            created[0]!({ dropId: "auth-drop-1", expiresAt: null })
            await first
        })
        expect(result.current.progress?.phase).toBe("encrypting")

        await act(async () => {
            created[1]!({ dropId: "auth-drop-2", expiresAt: null })
            await second
        })
        expect(result.current.progress?.phase).toBe("complete")
        expect(dropDeletes()).toHaveLength(1)
    })

    it("deletes the drop when addFile returns after the user cancelled", async () => {
        let resolveAdd!: (value: unknown) => void
        mocks.addFileToDrop.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveAdd = resolve
                }),
        )
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        let uploading!: Promise<void>
        act(() => {
            uploading = result.current.upload()
        })
        await waitFor(() => expect(mocks.addFileToDrop).toHaveBeenCalled())

        await act(async () => {
            await result.current.cancel()
        })
        // cancel() already removes the drop (and with it the pending file).
        expect(dropDeletes()).toHaveLength(1)

        await act(async () => {
            resolveAdd({
                fileId: "late-file",
                s3UploadId: "late-multipart",
                uploadUrls: { 1: "https://r2.example/late" },
            })
            await uploading
        })

        // The late reservation is aborted too, and no chunk is uploaded.
        await waitFor(() =>
            expect(mocks.fetch).toHaveBeenCalledWith(
                "/api/v1/drop/auth-drop-1/file/late-file",
                expect.objectContaining({ method: "DELETE" }),
            ),
        )
        expect(mocks.uploadChunk).not.toHaveBeenCalled()
    })

    it("keeps the progress of an upload started while the cancelled one is still being discarded", async () => {
        const untilAborted = (_url: string, _data: ArrayBuffer, signal: AbortSignal) =>
            new Promise((_resolve, reject) => {
                signal.addEventListener("abort", () => reject(new Error("aborted")))
            })
        mocks.uploadChunk.mockImplementation(untilAborted)
        let finishDelete!: (response: Response) => void
        mocks.fetch.mockImplementationOnce(() => new Promise((resolve) => (finishDelete = resolve)))
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        let first!: Promise<void>
        act(() => {
            first = result.current.upload()
        })
        await waitFor(() => expect(mocks.uploadChunk).toHaveBeenCalledTimes(1))

        let cancelling!: Promise<void>
        await act(async () => {
            cancelling = result.current.cancel()
            await first
        })
        expect(result.current.progress).toBeNull()

        act(() => {
            void result.current.upload()
        })
        await waitFor(() => expect(mocks.uploadChunk).toHaveBeenCalledTimes(2))

        await act(async () => {
            finishDelete(new Response(null, { status: 200 }))
            await cancelling
        })
        expect(result.current.progress?.phase).toBe("uploading")
    })

    it("aborts and discards an in-flight upload when the component unmounts", async () => {
        mocks.uploadChunk.mockImplementationOnce(
            (_url: string, _data: ArrayBuffer, signal: AbortSignal) =>
                new Promise((_resolve, reject) => {
                    signal.addEventListener("abort", () => reject(new Error("aborted")))
                }),
        )
        const { result, unmount } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        let uploading!: Promise<void>
        act(() => {
            uploading = result.current.upload()
        })
        await waitFor(() => expect(mocks.uploadChunk).toHaveBeenCalled())

        unmount()
        await uploading

        await waitFor(() => expect(dropDeletes()).toHaveLength(1))
        expect(mocks.finishDrop).not.toHaveBeenCalled()
        expect(mocks.toastError).not.toHaveBeenCalled()
    })
})

describe("useDropUpload when the page goes away", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubGlobal("fetch", mocks.fetch)
        mocks.fetch.mockReset().mockResolvedValue(new Response(null, { status: 200 }))
        unlockVault()
        mocks.activeOrganization.current = null
        mocks.createEncryptionContext.mockResolvedValue({
            keyString: "share-key",
            dropIvString: "drop-iv",
            key: {},
            dropIv: new Uint8Array(12),
        })
        mocks.generateFileIv.mockReturnValue("file-iv")
        mocks.base64UrlToArrayBuffer.mockReturnValue(new ArrayBuffer(12))
        mocks.encryptFilename.mockResolvedValue("encrypted-name")
        mocks.encryptChunk.mockResolvedValue(new ArrayBuffer(21))
        mocks.extractStoredKeyMaterial.mockReturnValue("owner-key-material")
        mocks.wrapDropKey.mockResolvedValue("wrapped-owner-key")
        mocks.wrapDropKeyForOrg.mockResolvedValue({ wrappedKey: "wrapped-org-key", orgKeyGeneration: 1 })
        mocks.createDrop.mockReset().mockResolvedValue({ dropId: "auth-drop-1", expiresAt: null })
        mocks.addFileToDrop.mockReset().mockResolvedValue({
            fileId: "auth-file-1",
            s3UploadId: "auth-multipart-1",
            uploadUrls: { 1: "https://r2.example/auth-part-1" },
        })
        mocks.uploadChunk.mockReset().mockResolvedValue("etag-1")
        mocks.finishDrop.mockReset().mockResolvedValue(undefined)
    })

    afterEach(() => {
        cleanup()
        vi.unstubAllGlobals()
    })

    function leavePage({ persisted }: { persisted: boolean }) {
        act(() => {
            window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted }))
        })
    }

    async function startUpload(until: () => void, options?: Parameters<typeof useDropUpload>[0]) {
        const { result } = renderHook(() => useDropUpload({ guest: false, ...options }))
        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        let uploading!: Promise<void>
        act(() => {
            uploading = result.current.upload()
        })
        await waitFor(until)
        return { result, uploading }
    }

    /** A chunk upload that ends when the test says so, or when it is aborted. */
    function pendingChunk() {
        let finish!: (etag: string) => void
        mocks.uploadChunk.mockImplementationOnce(
            (_url: string, _data: ArrayBuffer, signal: AbortSignal) =>
                new Promise((resolve, reject) => {
                    finish = resolve
                    signal.addEventListener("abort", () => reject(new Error("aborted")))
                }),
        )
        return { finish: (etag: string) => finish(etag) }
    }

    it("deletes the unfinished drop with a request that outlives the page", async () => {
        pendingChunk()
        const { uploading } = await startUpload(() => expect(mocks.uploadChunk).toHaveBeenCalled())

        leavePage({ persisted: false })
        await act(() => uploading)

        expect(mocks.fetch.mock.calls).toEqual([
            ["/api/v1/drop/auth-drop-1", expect.objectContaining({ method: "DELETE", keepalive: true })],
        ])
        expect(mocks.finishDrop).not.toHaveBeenCalled()
    })

    it("also aborts the files of a team drop, which a plain member may not delete", async () => {
        mocks.activeOrganization.current = { id: "org-1" }
        pendingChunk()
        const { uploading } = await startUpload(() => expect(mocks.uploadChunk).toHaveBeenCalled())

        leavePage({ persisted: false })
        await act(() => uploading)

        expect(mocks.fetch.mock.calls).toEqual([
            ["/api/v1/drop/auth-drop-1", expect.objectContaining({ method: "DELETE", keepalive: true })],
            [
                "/api/v1/drop/auth-drop-1/file/auth-file-1",
                expect.objectContaining({
                    method: "DELETE",
                    keepalive: true,
                    body: JSON.stringify({ upload_id: "auth-multipart-1" }),
                }),
            ],
        ])
    })

    it("does the same when leaving fails the running part upload before the event", async () => {
        mocks.activeOrganization.current = { id: "org-1" }
        // The page is gone before any answer arrives.
        mocks.fetch.mockReset().mockReturnValue(new Promise(() => undefined))
        mocks.uploadChunk.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        const { uploading } = await startUpload(() => expect(mocks.fetch).toHaveBeenCalled())
        await act(() => uploading)

        leavePage({ persisted: false })

        expect(mocks.fetch.mock.calls).toEqual([
            ["/api/v1/drop/auth-drop-1", expect.objectContaining({ method: "DELETE", keepalive: true })],
            [
                "/api/v1/drop/auth-drop-1/file/auth-file-1",
                expect.objectContaining({ method: "DELETE", keepalive: true }),
            ],
        ])
    })

    it("keeps the upload of a page that stays in the back/forward cache", async () => {
        const chunk = pendingChunk()
        const { result, uploading } = await startUpload(() => expect(mocks.uploadChunk).toHaveBeenCalled())

        leavePage({ persisted: true })
        expect(mocks.fetch).not.toHaveBeenCalled()

        chunk.finish("etag-1")
        await act(() => uploading)
        expect(result.current.progress?.phase).toBe("complete")
        expect(mocks.fetch).not.toHaveBeenCalled()
    })

    it("never deletes a drop that is being finished, waits for a retry, or is finished", async () => {
        let failFinish!: (error: Error) => void
        mocks.finishDrop.mockImplementationOnce(() => new Promise((_resolve, reject) => (failFinish = reject)))
        const { result, uploading } = await startUpload(() => expect(mocks.finishDrop).toHaveBeenCalled())

        leavePage({ persisted: false })
        await act(async () => {
            failFinish(new Error("Response lost"))
            await uploading
        })
        expect(result.current.hasPendingFinalization).toBe(true)
        leavePage({ persisted: false })

        await act(() => result.current.retryFinalization())
        expect(result.current.progress?.phase).toBe("complete")
        leavePage({ persisted: false })

        expect(mocks.fetch).not.toHaveBeenCalled()
    })

    it("does nothing once the upload was cancelled", async () => {
        pendingChunk()
        const { result, uploading } = await startUpload(() => expect(mocks.uploadChunk).toHaveBeenCalled())
        await act(async () => {
            await result.current.cancel()
            await uploading
        })
        expect(dropDeletes()).toHaveLength(1)

        leavePage({ persisted: false })
        expect(dropDeletes()).toHaveLength(1)
    })

    it.each([
        ["personal", null],
        ["team", { id: "org-1" }],
    ])("reports a %s drop as started, and as discarded only after its cleanup settled", async (_name, team) => {
        mocks.activeOrganization.current = team
        const onDropStarted = vi.fn()
        const onDropDiscarded = vi.fn()
        let finishDelete!: (response: Response) => void
        mocks.fetch.mockImplementationOnce(() => new Promise((resolve) => (finishDelete = resolve)))
        mocks.uploadChunk.mockRejectedValueOnce(new Error("R2 unreachable"))
        const { uploading } = await startUpload(() => expect(dropDeletes()).toHaveLength(1), {
            onDropStarted,
            onDropDiscarded,
        })
        await act(() => uploading)
        expect(onDropStarted).toHaveBeenCalledExactlyOnceWith("auth-drop-1")
        expect(onDropDiscarded).not.toHaveBeenCalled()

        await act(async () => finishDelete(new Response(null, { status: 200 })))
        expect(onDropDiscarded).toHaveBeenCalledExactlyOnceWith("auth-drop-1")
    })

    it("reports a cancelled drop as discarded, and a finished one not at all", async () => {
        const onDropDiscarded = vi.fn()
        pendingChunk()
        const { result, uploading } = await startUpload(() => expect(mocks.uploadChunk).toHaveBeenCalled(), {
            onDropDiscarded,
        })
        await act(async () => {
            await result.current.cancel()
            await uploading
        })
        expect(onDropDiscarded).toHaveBeenCalledExactlyOnceWith("auth-drop-1")

        await act(() => result.current.upload())
        expect(result.current.progress?.phase).toBe("complete")
        expect(onDropDiscarded).toHaveBeenCalledOnce()
    })
})

describe("useDropUpload drop creation", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        unlockVault()
        mocks.activeOrganization.current = null
        mocks.createEncryptionContext.mockResolvedValue({
            keyString: "share-key",
            dropIvString: "drop-iv",
            key: {},
            dropIv: new Uint8Array(12),
        })
        mocks.generateFileIv.mockReturnValue("file-iv")
        mocks.base64UrlToArrayBuffer.mockReturnValue(new ArrayBuffer(12))
        mocks.encryptFilename.mockResolvedValue("encrypted-name")
        mocks.encryptChunk.mockResolvedValue(new ArrayBuffer(21))
        mocks.extractStoredKeyMaterial.mockReturnValue("owner-key-material")
        mocks.wrapDropKey.mockResolvedValue("wrapped-owner-key")
        mocks.createDrop.mockReset().mockResolvedValue({ dropId: "auth-drop-1", expiresAt: null })
        mocks.addFileToDrop.mockReset().mockResolvedValue({
            fileId: "auth-file-1",
            s3UploadId: "auth-multipart-1",
            uploadUrls: { 1: "https://r2.example/auth-part-1" },
        })
        mocks.uploadChunk.mockReset().mockResolvedValue("etag-1")
        mocks.finishDrop.mockResolvedValue(undefined)
    })

    afterEach(() => cleanup())

    it("wraps the key again when the team key was rotated on another device", async () => {
        mocks.activeOrganization.current = { id: "org-1" }
        mocks.wrapDropKeyForOrg
            .mockResolvedValueOnce({ wrappedKey: "wrapped-with-old-key", orgKeyGeneration: 1 })
            .mockResolvedValueOnce({
                wrappedKey: "wrapped-with-new-key",
                orgKeyGeneration: 2,
                orgKeyOrganizationId: "org-1",
            })
        mocks.createDrop.mockRejectedValueOnce(
            Object.assign(new Error("Team encryption key changed"), { code: "ORG_KEY_GENERATION_MISMATCH" }),
        )
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        await act(async () => {
            await result.current.upload()
        })

        expect(result.current.progress?.phase).toBe("complete")
        expect(mocks.createDrop).toHaveBeenCalledTimes(2)
        expect(mocks.createDrop.mock.calls[1]![0]).toMatchObject({
            wrappedKey: "wrapped-with-new-key",
            orgKeyGeneration: 2,
            orgKeyOrganizationId: "org-1",
        })
        expect(mocks.wrapDropKeyForOrg).toHaveBeenCalledWith("owner-key-material", "org-1")
        expect(mocks.toastError).not.toHaveBeenCalled()
    })

    it("does not wrap the key again when the active team changed in another tab", async () => {
        mocks.activeOrganization.current = { id: "org-1" }
        mocks.wrapDropKeyForOrg.mockResolvedValue({ wrappedKey: "wrapped", orgKeyGeneration: 1 })
        const message = "Your active team changed. Reload and try again."
        mocks.createDrop.mockRejectedValueOnce(Object.assign(new Error(message), { code: "CONFLICT" }))
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["hello"], "hello.txt")]))
        await act(async () => {
            await result.current.upload()
        })

        expect(mocks.createDrop).toHaveBeenCalledTimes(1)
        expect(mocks.toastError).toHaveBeenCalledWith(message)
    })

    it("declares a generic type for a file whose own type the server refuses", async () => {
        const { result } = renderHook(() => useDropUpload({ guest: false }))

        act(() => result.current.setFiles([new File(["<p>hi</p>"], "page.html", { type: "text/html" })]))
        await act(async () => {
            await result.current.upload()
        })

        expect(mocks.addFileToDrop.mock.calls[0]![1]).toMatchObject({ mimeType: "application/octet-stream" })
    })
})
