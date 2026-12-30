import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { DropData, StorageData } from "@/actions/drop"

const LINK_KEY = "A".repeat(43)
const PASSWORD_DROP_KEY = "B".repeat(43)
const GOOD_KEY = "C".repeat(43)

const fetchWrappedDropKeys = vi.fn()
const unwrapDropKey = vi.fn()
const exportKeyBase64Url = vi.fn()
const decryptFilename = vi.fn()
const base64UrlToArrayBuffer = vi.fn(() => new ArrayBuffer(12))
const callBase64UrlToArrayBuffer = base64UrlToArrayBuffer as unknown as (value: string) => ArrayBuffer
const writeText = vi.fn()
const windowOpen = vi.fn()

vi.mock("sonner", () => ({
    toast: {
        error: vi.fn(),
        success: vi.fn(),
    },
}))

vi.mock("@/actions/drop", () => ({
    toggleDropAction: vi.fn().mockResolvedValue({ data: { disabled: true } }),
    deleteDropAction: vi.fn().mockResolvedValue({}),
}))

vi.mock("@/components/vault/vault-provider", () => ({
    useVault: () => ({ unwrapDropKey }),
}))

vi.mock("@/lib/vault/drop-keys.client", () => ({
    fetchWrappedDropKeys: () => fetchWrappedDropKeys(),
}))

vi.mock("@/lib/vault/crypto", () => ({
    exportKeyBase64Url: (key: CryptoKey) => exportKeyBase64Url(key),
}))

vi.mock("@/lib/crypto/service.client", () => ({
    cryptoService: {
        base64UrlToArrayBuffer: (value: string) => callBase64UrlToArrayBuffer(value),
        decryptFilename: (encryptedFilename: string, key: CryptoKey, iv: Uint8Array) =>
            decryptFilename(encryptedFilename, key, iv),
    },
}))

vi.mock("@/components/drop/qr-code-share", () => ({
    QRCodeShare: ({ encryptionKey, url }: { encryptionKey?: string | null; url: string }) => (
        <div data-key={encryptionKey ?? ""} data-testid={`qr-share:${url.split("/").pop() ?? "drop"}`} data-url={url} />
    ),
}))

const storage: StorageData = {
    used: "0",
    limit: "1024",
}

function createDrop(overrides: Partial<DropData>): DropData {
    return {
        id: "drop-default",
        encryptedTitle: null,
        iv: "abcdefghijklmnop",
        downloads: 0,
        maxDownloads: null,
        expiresAt: null,
        customKey: false,
        disabled: false,
        takenDown: false,
        takedownReason: null,
        restrictToRecipients: false,
        files: [
            {
                id: "file-default",
                encryptedName: "enc-default-name",
                size: "128",
                mimeType: "text/plain",
                iv: "ponmlkjihgfedcba",
            },
        ],
        ...overrides,
    }
}

describe("DropList", () => {
    beforeEach(() => {
        cleanup()
    })

    beforeEach(() => {
        fetchWrappedDropKeys.mockReset()
        unwrapDropKey.mockReset()
        exportKeyBase64Url.mockReset()
        decryptFilename.mockReset()
        base64UrlToArrayBuffer.mockClear()
        writeText.mockReset()
        writeText.mockResolvedValue(undefined)
        windowOpen.mockReset()

        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { writeText },
        })
        Object.defineProperty(window, "open", {
            configurable: true,
            value: windowOpen,
        })

        decryptFilename.mockImplementation(async (encryptedName: string) => {
            if (encryptedName === "enc-link-name") return "link.txt"
            if (encryptedName === "enc-password-name") return "protected.txt"
            if (encryptedName === "enc-good-name") return "good.txt"
            return encryptedName
        })

        exportKeyBase64Url.mockImplementation(async (wrappedKey: string) => {
            if (wrappedKey === "wrapped-link") return LINK_KEY
            if (wrappedKey === "wrapped-password") return PASSWORD_DROP_KEY
            if (wrappedKey === "wrapped-good") return GOOD_KEY
            return null
        })
    })

    it("keeps the recovered key out of the row UI while using it in link actions", async () => {
        const origin = window.location.origin
        fetchWrappedDropKeys.mockResolvedValue([
            { dropId: "drop-link", wrappedKey: "wrapped-link", vaultGeneration: 1 },
        ])
        unwrapDropKey.mockImplementation(async (wrappedKey: string) => wrappedKey as unknown as CryptoKey)

        const drop = createDrop({
            id: "drop-link",
            files: [
                {
                    id: "file-link",
                    encryptedName: "enc-link-name",
                    size: "256",
                    mimeType: "text/plain",
                    iv: "ponmlkjihgfedcba",
                },
            ],
        })

        const { DropList } = await import("@/components/drop/drop-list")
        render(<DropList initialDrops={[drop]} storage={storage} />)

        expect(await screen.findByText("link.txt")).toBeTruthy()
        expect(screen.queryByText(LINK_KEY)).toBeNull()
        expect(screen.queryByText("Encryption key")).toBeNull()

        const qrShare = screen.getByTestId("qr-share:drop-link")
        expect(qrShare.getAttribute("data-url")).toBe(`${origin}/d/drop-link`)
        expect(qrShare.getAttribute("data-key")).toBe(LINK_KEY)

        fireEvent.click(screen.getByLabelText("Copy Link"))
        expect(writeText).toHaveBeenCalledWith(`${origin}/d/drop-link#${LINK_KEY}`)

        fireEvent.click(screen.getByLabelText("Open / Download"))
        expect(windowOpen).toHaveBeenCalledWith(`${origin}/d/drop-link#${LINK_KEY}`, "_blank", "noopener,noreferrer")
    })

    it("keeps the current list on screen while a refresh re-decrypts", async () => {
        unwrapDropKey.mockImplementation(async (wrappedKey: string) => wrappedKey as unknown as CryptoKey)
        fetchWrappedDropKeys.mockResolvedValueOnce([
            { dropId: "drop-link", wrappedKey: "wrapped-link", vaultGeneration: 1 },
        ])
        const linkDrop = createDrop({
            id: "drop-link",
            files: [
                {
                    id: "file-link",
                    encryptedName: "enc-link-name",
                    size: "1",
                    mimeType: "text/plain",
                    iv: "ponmlkjihgfedcba",
                },
            ],
        })

        const { DropList } = await import("@/components/drop/drop-list")
        const { rerender, container } = render(<DropList initialDrops={[linkDrop]} storage={storage} />)
        expect(await screen.findByText("link.txt")).toBeTruthy()

        // Simulate router.refresh(): new server props whose key fetch is slow.
        let releaseRefresh!: (value: unknown) => void
        fetchWrappedDropKeys.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    releaseRefresh = resolve
                }),
        )
        const goodDrop = createDrop({
            id: "drop-good",
            files: [
                {
                    id: "file-good",
                    encryptedName: "enc-good-name",
                    size: "1",
                    mimeType: "text/plain",
                    iv: "ponmlkjihgfedcba",
                },
            ],
        })
        rerender(<DropList initialDrops={[linkDrop, goodDrop]} storage={storage} />)
        await new Promise((resolve) => setTimeout(resolve, 10))

        // No skeleton: the previous rows remain while the refresh decrypts.
        expect(screen.getByText("link.txt")).toBeTruthy()
        expect(container.querySelector(".animate-pulse")).toBeNull()

        releaseRefresh([
            { dropId: "drop-link", wrappedKey: "wrapped-link", vaultGeneration: 1 },
            { dropId: "drop-good", wrappedKey: "wrapped-good", vaultGeneration: 1 },
        ])
        expect(await screen.findByText("good.txt")).toBeTruthy()
    })

    it("says the details failed to load when the key request fails", async () => {
        fetchWrappedDropKeys.mockRejectedValueOnce(new Error("Too many attempts"))
        const { toast } = await import("sonner")

        const { DropList } = await import("@/components/drop/drop-list")
        render(<DropList initialDrops={[createDrop({ id: "drop-link" })]} storage={storage} />)

        await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to load some drop details"))
    })

    it("offers another try when the key request fails", async () => {
        fetchWrappedDropKeys.mockRejectedValueOnce(new Error("Too many attempts")).mockResolvedValue([])

        const { DropList } = await import("@/components/drop/drop-list")
        render(<DropList initialDrops={[createDrop({ id: "drop-link", customKey: true })]} storage={storage} />)

        fireEvent.click(await screen.findByRole("button", { name: "Try again" }))

        await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).toBeNull())
        expect(fetchWrappedDropKeys).toHaveBeenCalledTimes(2)
    })

    it("reports a link toggle that never reached the server", async () => {
        fetchWrappedDropKeys.mockResolvedValue([])
        const { toggleDropAction } = await import("@/actions/drop")
        vi.mocked(toggleDropAction).mockRejectedValueOnce(new TypeError("Failed to fetch"))
        const { toast } = await import("sonner")

        const { DropList } = await import("@/components/drop/drop-list")
        render(<DropList initialDrops={[createDrop({})]} storage={storage} />)
        fireEvent.click(await screen.findByLabelText("Disable Link"))

        await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't reach the server. Please try again."))
        expect(screen.getByLabelText("Disable Link")).toBeTruthy()
    })

    it("tells the owner why a drop was taken down", async () => {
        fetchWrappedDropKeys.mockResolvedValue([])

        const { DropList } = await import("@/components/drop/drop-list")
        render(
            <DropList
                initialDrops={[createDrop({ takenDown: true, takedownReason: "Reported as malware" })]}
                storage={storage}
            />,
        )

        expect(await screen.findByText("Reason: Reported as malware")).toBeTruthy()
    })

    it("keeps password-protected drops on the password flow and does not reveal the raw key", async () => {
        const origin = window.location.origin
        fetchWrappedDropKeys.mockResolvedValue([
            { dropId: "drop-password", wrappedKey: "wrapped-password", vaultGeneration: 1 },
        ])
        unwrapDropKey.mockImplementation(async (wrappedKey: string) => wrappedKey as unknown as CryptoKey)

        const drop = createDrop({
            id: "drop-password",
            customKey: true,
            files: [
                {
                    id: "file-password",
                    encryptedName: "enc-password-name",
                    size: "512",
                    mimeType: "text/plain",
                    iv: "ponmlkjihgfedcba",
                },
            ],
        })

        const { DropList } = await import("@/components/drop/drop-list")
        render(<DropList initialDrops={[drop]} storage={storage} />)

        expect(await screen.findByText("protected.txt")).toBeTruthy()
        expect(screen.getByText("Protected")).toBeTruthy()
        expect(screen.queryByText("Encryption key")).toBeNull()
        expect(screen.queryByText(PASSWORD_DROP_KEY)).toBeNull()

        const qrShare = screen.getByTestId("qr-share:drop-password")
        expect(qrShare.getAttribute("data-url")).toBe(`${origin}/d/drop-password`)
        expect(qrShare.getAttribute("data-key")).toBe("")

        fireEvent.click(screen.getByLabelText("Copy Link"))
        expect(writeText).toHaveBeenCalledWith(`${origin}/d/drop-password`)

        fireEvent.click(screen.getByLabelText("Open / Download"))
        expect(windowOpen).toHaveBeenCalledWith(`${origin}/d/drop-password`, "_blank", "noopener,noreferrer")
    })

    it("isolates key failures to the affected row", async () => {
        fetchWrappedDropKeys.mockResolvedValue([
            { dropId: "drop-good", wrappedKey: "wrapped-good", vaultGeneration: 1 },
            { dropId: "drop-bad", wrappedKey: "wrapped-bad", vaultGeneration: 1 },
        ])
        unwrapDropKey.mockImplementation(async (wrappedKey: string) => {
            if (wrappedKey === "wrapped-bad") {
                throw new Error("unwrap failed")
            }
            return wrappedKey as unknown as CryptoKey
        })

        const goodDrop = createDrop({
            id: "drop-good",
            files: [
                {
                    id: "file-good",
                    encryptedName: "enc-good-name",
                    size: "128",
                    mimeType: "text/plain",
                    iv: "ponmlkjihgfedcba",
                },
            ],
        })
        const badDrop = createDrop({
            id: "drop-bad",
            files: [
                {
                    id: "file-bad",
                    encryptedName: "enc-bad-name",
                    size: "64",
                    mimeType: "text/plain",
                    iv: "ponmlkjihgfedcba",
                },
            ],
        })

        const { DropList } = await import("@/components/drop/drop-list")
        render(<DropList initialDrops={[goodDrop, badDrop]} storage={storage} />)

        expect(await screen.findByText("good.txt")).toBeTruthy()

        const unavailableRow = screen.getByText("Drop drop-bad...").closest("tr")
        expect(unavailableRow).toBeTruthy()

        const unavailableCopyButton = within(unavailableRow as HTMLElement).getByLabelText(
            "Copy Link",
        ) as HTMLButtonElement
        const unavailableToggleButton = within(unavailableRow as HTMLElement).getByLabelText(
            "Disable Link",
        ) as HTMLButtonElement

        expect(unavailableCopyButton.disabled).toBe(true)
        expect(unavailableToggleButton.disabled).toBe(false)
        expect(screen.queryByText(GOOD_KEY)).toBeNull()
    })
})
