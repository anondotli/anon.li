import { act } from "@testing-library/react"
import { hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DropDownloadPage } from "@/components/drop/download"
import type { DropMetadata } from "@/lib/drop/actions.client"

vi.mock("@/lib/drop/actions.client", () => ({ recordDownload: vi.fn() }))

vi.mock("@/lib/crypto/service.client", () => ({
    cryptoService: {
        importKey: vi.fn().mockResolvedValue({}),
        base64UrlToArrayBuffer: vi.fn().mockReturnValue(new ArrayBuffer(12)),
        decryptFilename: vi.fn().mockResolvedValue("report.bin"),
        decryptMessage: vi.fn(),
    },
}))

const drop: DropMetadata = {
    id: "drop-1",
    encryptedTitle: null,
    encryptedMessage: null,
    iv: "drop-iv",
    customKey: false,
    salt: null,
    customKeyData: null,
    customKeyIv: null,
    downloads: 0,
    maxDownloads: null,
    expiresAt: null,
    hideBranding: false,
    createdAt: new Date(0).toISOString(),
    files: [
        {
            id: "file-1",
            encryptedName: "encrypted-name",
            size: "19",
            mimeType: "application/octet-stream",
            iv: "file-iv",
            chunkSize: 3,
            chunkCount: 1,
        },
    ],
}

let root: Root | null = null
let container: HTMLElement | null = null

async function hydrate(html: string, page: React.ReactNode) {
    const recoverableErrors: unknown[] = []
    container = document.createElement("div")
    container.innerHTML = html
    document.body.append(container)
    await act(async () => {
        root = hydrateRoot(container!, page, { onRecoverableError: (error) => recoverableErrors.push(error) })
    })
    return { container, recoverableErrors }
}

afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    root = null
    container = null
    window.history.replaceState({}, "", "/")
})

describe("Drop download page", () => {
    it("does not ask for a key in the server HTML and opens a link with a key after hydration", async () => {
        window.history.replaceState({}, "", `/d/drop-1#${"k".repeat(43)}`)
        const page = <DropDownloadPage fileId="drop-1" initialDrop={drop} initialError={null} />

        const html = renderToString(page)
        expect(html).toContain("Preparing your files...")
        expect(html).not.toContain("Enter Decryption Key")

        const { container, recoverableErrors } = await hydrate(html, page)

        await vi.waitFor(() => expect(container.textContent).toContain("report.bin"))
        expect(recoverableErrors).toEqual([])
    })

    it("asks for the key when the link has none", async () => {
        window.history.replaceState({}, "", "/d/drop-1")
        const page = <DropDownloadPage fileId="drop-1" initialDrop={drop} initialError={null} />

        const { container } = await hydrate(renderToString(page), page)

        await vi.waitFor(() => expect(container.textContent).toContain("Enter Decryption Key"))
    })

    it("shows why an unavailable drop can't be opened", () => {
        const html = renderToString(
            <DropDownloadPage fileId="drop-1" initialDrop={null} initialError="Drop not found" />,
        )

        expect(html).toContain("Drop Not Found")
    })
})
