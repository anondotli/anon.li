import type { DeleteObjectsCommandOutput } from "@aws-sdk/client-s3"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

describe("storage configuration", () => {
    beforeEach(() => {
        vi.resetModules()
        vi.stubEnv("R2_ACCESS_KEY_ID", "test-access-key")
        vi.stubEnv("R2_SECRET_ACCESS_KEY", "test-secret-key")
        vi.stubEnv("R2_ENDPOINT", "https://account-id.r2.cloudflarestorage.com")
        // A stale/public endpoint must never be used for signed object access.
        vi.stubEnv("R2_PUBLIC_ENDPOINT", "https://r2.anon.li")
        vi.stubEnv("R2_BUCKET_NAME", "anon-li-files")
    })

    afterEach(() => {
        vi.resetModules()
    })

    it("signs download URLs against the private R2 S3 endpoint and bucket", async () => {
        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")

        const presignedUrl = await getPresignedDownloadUrl("drop/file-123", 60)
        const parsedUrl = new URL(presignedUrl)

        expect(parsedUrl.origin).toBe("https://account-id.r2.cloudflarestorage.com")
        expect(parsedUrl.pathname).toBe("/anon-li-files/drop/file-123")
        expect(parsedUrl.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256")
        expect(parsedUrl.searchParams.get("X-Amz-Expires")).toBe("60")
    })

    it("does not require a public bucket endpoint", async () => {
        vi.stubEnv("R2_PUBLIC_ENDPOINT", undefined)

        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")
        const presignedUrl = await getPresignedDownloadUrl("drop/file-123", 60)

        expect(new URL(presignedUrl).origin).toBe("https://account-id.r2.cloudflarestorage.com")
    })

    it("batches object deletions at the S3 limit", async () => {
        const { DeleteObjectsCommand, S3Client } = await import("@aws-sdk/client-s3")
        const clientPrototype = S3Client.prototype as unknown as {
            send(command: InstanceType<typeof DeleteObjectsCommand>): Promise<DeleteObjectsCommandOutput>
        }
        const send = vi.spyOn(clientPrototype, "send").mockResolvedValue({
            $metadata: {},
        })
        const { deleteObjects } = await import("@/lib/infra/storage")
        const keys = Array.from({ length: 2_500 }, (_, index) => `key-${index}`)

        await expect(deleteObjects(keys)).resolves.toEqual([])
        expect(send).toHaveBeenCalledTimes(3)

        const batchSizes = send.mock.calls.map(([command]) => {
            if (!(command instanceof DeleteObjectsCommand)) {
                throw new Error("Expected an S3 DeleteObjectsCommand")
            }
            return command.input.Delete?.Objects?.length
        })
        expect(batchSizes).toEqual([1_000, 1_000, 500])
    })

    it("throws a service-unavailable error when the private S3 endpoint is missing", async () => {
        vi.stubEnv("R2_ENDPOINT", undefined)

        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")

        await expect(getPresignedDownloadUrl("drop/file-123", 60)).rejects.toMatchObject({
            name: "ServiceUnavailableError",
            statusCode: 503,
        })
    })

    it("invalidates cached storage env when config changes in non-production", async () => {
        const { getPresignedDownloadUrl } = await import("@/lib/infra/storage")

        const initialUrl = await getPresignedDownloadUrl("drop/file-123", 60)
        expect(new URL(initialUrl).origin).toBe("https://account-id.r2.cloudflarestorage.com")

        vi.stubEnv("R2_ENDPOINT", "https://other-account.r2.cloudflarestorage.com")

        const nextUrl = await getPresignedDownloadUrl("drop/file-123", 60)
        expect(new URL(nextUrl).origin).toBe("https://other-account.r2.cloudflarestorage.com")
    })

    it("binds every upload URL to the exact encrypted part length", async () => {
        const { buildMultipartUploadParts, getChunkPresignedUrls } = await import("@/lib/infra/storage")
        const chunkSize = 50 * 1024 * 1024
        const finalPlaintextSize = 7 * 1024 * 1024
        const parts = buildMultipartUploadParts(chunkSize + finalPlaintextSize + 32, chunkSize, 2)

        expect(parts).toEqual([
            { partNumber: 1, contentLength: chunkSize + 16 },
            { partNumber: 2, contentLength: finalPlaintextSize + 16 },
        ])

        const urls = await getChunkPresignedUrls("drop/file-123", "upload-123", parts)
        for (const part of parts) {
            const parsedUrl = new URL(urls[part.partNumber]!)
            expect(parsedUrl.searchParams.get("partNumber")).toBe(String(part.partNumber))
            expect(parsedUrl.searchParams.get("uploadId")).toBe("upload-123")
            expect(parsedUrl.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toContain("content-length")
        }
    })

    it("rejects multipart shapes that cannot match the declared encrypted size", async () => {
        const { buildMultipartUploadParts } = await import("@/lib/infra/storage")

        expect(() => buildMultipartUploadParts(100, 50 * 1024 * 1024, 2)).toThrow("Invalid multipart upload shape")
    })

    it("fails a request that R2 does not answer in time", async () => {
        const handlerOptions = vi.fn()
        vi.doMock("@smithy/node-http-handler", async (importOriginal) => {
            const original = await importOriginal<typeof import("@smithy/node-http-handler")>()
            return {
                ...original,
                NodeHttpHandler: class extends original.NodeHttpHandler {
                    constructor(options: ConstructorParameters<typeof original.NodeHttpHandler>[0]) {
                        super(options)
                        handlerOptions(options)
                    }
                },
            }
        })
        try {
            const { S3Client } = await import("@aws-sdk/client-s3")
            vi.spyOn(S3Client.prototype, "send").mockResolvedValue({ $metadata: {} } as never)
            const { deleteObject } = await import("@/lib/infra/storage")
            await deleteObject("drop/file-123")
        } finally {
            vi.doUnmock("@smithy/node-http-handler")
        }

        // Without throwOnRequestTimeout the SDK only logs a warning.
        expect(handlerOptions).toHaveBeenCalledWith(
            expect.objectContaining({ requestTimeout: 30_000, throwOnRequestTimeout: true }),
        )
    })

    it("keeps finishing an upload within its database transaction, without cutting off a slow success", async () => {
        const { S3Client } = await import("@aws-sdk/client-s3")
        const send = vi
            .spyOn(S3Client.prototype, "send")
            .mockResolvedValue({ $metadata: {}, ContentLength: 1 } as never)
        const timeout = vi.spyOn(AbortSignal, "timeout")
        const { completeMultipartUpload, getObjectMetadata } = await import("@/lib/infra/storage")

        await completeMultipartUpload("drop/file-123", "upload-123", [{ PartNumber: 1, ETag: "etag-1" }])
        await getObjectMetadata("drop/file-123")

        const [completeLimit, metadataLimit] = timeout.mock.calls.map(([ms]) => ms)
        // One attempt may use the whole limit, so the SDK does not give up at 30s and ask again.
        expect(send.mock.calls[0]?.[1]).toEqual({ requestTimeout: completeLimit, abortSignal: expect.any(AbortSignal) })
        expect(send.mock.calls[1]?.[1]).toEqual({ abortSignal: expect.any(AbortSignal) })
        expect(completeLimit).toBeGreaterThan(30_000)
        // The finalization transaction is rolled back after 120 seconds.
        expect(completeLimit! + metadataLimit!).toBeLessThan(120_000)
    })

    it("returns null only when R2 responds that the object was not found", async () => {
        const { S3Client } = await import("@aws-sdk/client-s3")
        const notFound = Object.assign(new Error("Not Found"), {
            name: "NotFound",
            $metadata: { httpStatusCode: 404 },
        })
        vi.spyOn(S3Client.prototype, "send").mockRejectedValue(notFound)
        const { getObjectMetadata } = await import("@/lib/infra/storage")

        await expect(getObjectMetadata("drop/missing-file")).resolves.toBeNull()
    })

    it.each([
        [
            "authentication",
            Object.assign(new Error("Forbidden"), {
                name: "AccessDenied",
                $metadata: { httpStatusCode: 403 },
            }),
        ],
        [
            "service",
            Object.assign(new Error("Unavailable"), {
                name: "ServiceUnavailable",
                $metadata: { httpStatusCode: 503 },
            }),
        ],
        ["network", new Error("socket hang up")],
    ])("rethrows %s errors while reading object metadata", async (_kind, failure) => {
        const { S3Client } = await import("@aws-sdk/client-s3")
        vi.spyOn(S3Client.prototype, "send").mockRejectedValue(failure)
        const { getObjectMetadata } = await import("@/lib/infra/storage")

        await expect(getObjectMetadata("drop/file-123")).rejects.toBe(failure)
    })
})
