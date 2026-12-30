// @vitest-environment jsdom

/** The type a public form declares for an attachment, in both upload requests. */

import { afterEach, expect, it, vi } from "vitest"

vi.mock("@/lib/crypto/service.client", () => ({
    calculateEncryptedSize: (size: number) => size + 16,
    CryptoConfig: {
        getChunkParams: (size: number) => ({ chunkSize: size, chunkCount: 1 }),
        getConcurrency: () => 1,
    },
    cryptoService: {
        createEncryptionContext: async () => ({ keyString: "key", dropIvString: "drop-iv", key: {} }),
        generateFileIv: () => "file-iv",
        base64UrlToArrayBuffer: () => new ArrayBuffer(12),
        encryptFilename: async () => "encrypted-name",
        encryptChunk: async () => new ArrayBuffer(21),
    },
}))
vi.mock("@/lib/drop/api.client", () => ({ uploadChunk: async () => "etag-1" }))

import { uploadFormAttachments } from "@/lib/form/file-upload.client"

afterEach(() => vi.unstubAllGlobals())

it("declares a generic type for an attachment whose own type the server refuses", async () => {
    const declared: unknown[] = []
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
        const body = init?.body ? JSON.parse(String(init.body)) : null
        if (url.endsWith("/upload-token")) {
            declared.push(body.files[0].mime_type)
            return Response.json({ data: { drop_id: "drop-1", upload_token: "t".repeat(43), expires_at: null } })
        }
        if (url.endsWith("/file")) {
            declared.push(body.mime_type)
            return Response.json({
                data: { file_id: "file-1", upload_id: "upload-1", upload_urls: { 1: "https://r2.example/1" } },
            })
        }
        return Response.json({ data: {} })
    })

    await uploadFormAttachments({
        formId: "form-1",
        files: [
            {
                fieldId: "attachment",
                fieldLabel: "Attachment",
                file: new File(["<p>hi</p>"], "page.html", { type: "text/html" }),
            },
        ],
        signal: new AbortController().signal,
    })

    expect(declared).toEqual(["application/octet-stream", "application/octet-stream"])
})
