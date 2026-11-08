import { describe, expect, it } from "vitest"

import {
    finishDropBody,
    parseProvisionedFileResponse,
    parseUploadTargetResponse,
    provisionFileBody,
} from "@/lib/drop/upload-wire.client"

describe("drop upload response validation", () => {
    it("accepts exact capability and multipart response shapes", () => {
        expect(
            parseUploadTargetResponse({
                drop_id: "drop-1",
                upload_token: "A".repeat(43),
                expires_at: "2026-08-01T12:00:00.000Z",
                owner_key_stored: false,
            }),
        ).toEqual({
            dropId: "drop-1",
            uploadToken: "A".repeat(43),
            expiresAt: "2026-08-01T12:00:00.000Z",
        })

        expect(
            parseProvisionedFileResponse(
                {
                    file_id: "file-1",
                    upload_id: "multipart-1",
                    upload_urls: {
                        1: "https://storage.example/part/1?signature=one",
                        2: "https://storage.example/part/2?signature=two",
                    },
                },
                2,
            ),
        ).toEqual({
            fileId: "file-1",
            s3UploadId: "multipart-1",
            uploadUrls: {
                1: "https://storage.example/part/1?signature=one",
                2: "https://storage.example/part/2?signature=two",
            },
        })
    })

    it("rejects malformed capabilities and incomplete multipart URLs", () => {
        expect(() => parseUploadTargetResponse({ drop_id: "drop-1", upload_token: "short", expires_at: null })).toThrow(
            "invalid upload token response",
        )

        expect(() =>
            parseProvisionedFileResponse(
                {
                    file_id: "file-1",
                    upload_id: "multipart-1",
                    upload_urls: { 1: "https://storage.example/part/1" },
                },
                2,
            ),
        ).toThrow("incomplete file upload response")
    })

    it("rejects active-content and insecure remote upload URLs", () => {
        expect(() =>
            parseProvisionedFileResponse(
                {
                    file_id: "file-1",
                    upload_id: "multipart-1",
                    upload_urls: { 1: "javascript:alert(1)" },
                },
                1,
            ),
        ).toThrow("unsafe file upload URL")

        expect(() =>
            parseProvisionedFileResponse(
                {
                    file_id: "file-1",
                    upload_id: "multipart-1",
                    upload_urls: { 1: "http://storage.example/part/1" },
                },
                1,
            ),
        ).toThrow("unsafe file upload URL")

        expect(
            parseProvisionedFileResponse(
                {
                    file_id: "file-1",
                    upload_id: "multipart-1",
                    upload_urls: { 1: "http://localhost:9000/part/1" },
                },
                1,
            ).uploadUrls[1],
        ).toBe("http://localhost:9000/part/1")
    })
})

describe("drop upload request bodies", () => {
    it("sends the provisioned file and the finished parts in wire form", () => {
        expect(
            provisionFileBody({
                size: 100,
                encryptedName: "name",
                iv: "1234567890123456",
                mimeType: "text/plain",
                chunkCount: 1,
                chunkSize: 84,
                formFieldId: "q1",
            }),
        ).toEqual({
            size: 100,
            encrypted_name: "name",
            iv: "1234567890123456",
            mime_type: "text/plain",
            chunk_count: 1,
            chunk_size: 84,
            form_field_id: "q1",
        })

        expect(finishDropBody([{ fileId: "f1", chunks: [{ chunkIndex: 0, etag: '"abc"' }] }])).toEqual({
            files: [{ file_id: "f1", chunks: [{ chunk_index: 0, etag: '"abc"' }] }],
        })
    })
})
