/**
 * Contract tests for the Drop routes: snake_case bodies in and out, the
 * envelope on every answer, and one status and code per refusal reason.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DELETE as REVOKE_RECIPIENT } from "@/app/api/v1/drop/[id]/recipients/[recipientId]/route"
import { GET as LIST_RECIPIENTS, POST as ADD_RECIPIENTS } from "@/app/api/v1/drop/[id]/recipients/route"
import { GET as GET_METADATA, PATCH } from "@/app/api/v1/drop/[id]/route"
import { GET as LIST_DROPS } from "@/app/api/v1/drop/route"
import { DropUnavailableError, type DropUnavailableReason } from "@/lib/drop/availability"
import { apiRequest, expectData, expectError, expectList, expectSnakeCase, params } from "@/tests/helpers/api"

const h = vi.hoisted(() => ({
    DropService: {
        listDrops: vi.fn(),
        completeDrop: vi.fn(),
        finishDrop: vi.fn(),
        toggleDrop: vi.fn(),
        setDropDisabled: vi.fn(),
        listRecipients: vi.fn(),
        addRecipients: vi.fn(),
        revokeRecipient: vi.fn(),
    },
    getPublicDropMetadata: vi.fn(),
    getUserById: vi.fn(),
}))

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => ({
        userId: "user-1",
        organizationId: null,
        orgRole: null,
    })),
)
vi.mock("@/lib/services/drop/service", () => ({ DropService: h.DropService }))
vi.mock("@/lib/drop/metadata", () => ({ getPublicDropMetadata: h.getPublicDropMetadata }))
vi.mock("@/lib/data/user", () => ({ getUserById: h.getUserById }))
vi.mock("@/lib/data/auth", () => ({ getOrgLimitContext: vi.fn() }))
vi.mock("@/lib/infra/rate-limit", () => ({
    getClientIp: vi.fn().mockResolvedValue("127.0.0.1"),
    rateLimit: vi.fn().mockResolvedValue(null),
}))
vi.mock("@/lib/services/form/upload", () => ({
    resolveTokenUploadAccess: vi.fn(),
    scopeForTokenUploadAccess: vi.fn(),
}))

const created = new Date("2026-01-01T00:00:00.000Z")
const drop = { id: "drop-1" }

beforeEach(() => {
    h.getUserById.mockResolvedValue({ storageUsed: BigInt(10), storageLimit: null, subscriptions: [] })
})

describe("GET /api/v1/drop", () => {
    it("lists drops in snake_case with storage usage in meta", async () => {
        h.DropService.listDrops.mockResolvedValue({
            total: 1,
            drops: [
                {
                    id: "drop-1",
                    encryptedTitle: "ct",
                    iv: "1234567890123456",
                    downloads: 1,
                    maxDownloads: 5,
                    expiresAt: null,
                    customKey: false,
                    hideBranding: false,
                    disabled: false,
                    takenDown: false,
                    takedownReason: null,
                    uploadComplete: true,
                    createdAt: created,
                    fileCount: 1,
                    totalSize: "100",
                    files: [
                        {
                            id: "file-1",
                            encryptedName: "n",
                            size: "100",
                            mimeType: "text/plain",
                            iv: "abcdefghijklmnop",
                        },
                    ],
                },
            ],
        })

        const { data, meta } = await expectList(await LIST_DROPS(apiRequest("GET", "/api/v1/drop")))

        expectSnakeCase(data)
        expect(data[0]).toMatchObject({ id: "drop-1", max_downloads: 5, upload_complete: true, total_size: "100" })
        expect(meta.storage).toEqual({ used: "10", limit: expect.any(String) })
    })
})

describe("GET /api/v1/drop/:id", () => {
    it("returns the download metadata in the envelope, in snake_case", async () => {
        h.getPublicDropMetadata.mockResolvedValue({
            id: "drop-1",
            encryptedTitle: null,
            encryptedMessage: null,
            iv: "1234567890123456",
            customKey: true,
            salt: "s".repeat(43),
            customKeyData: "k",
            customKeyIv: "abcdefghijklmnop",
            downloads: 0,
            maxDownloads: null,
            expiresAt: null,
            hideBranding: false,
            createdAt: created.toISOString(),
            files: [
                {
                    id: "file-1",
                    encryptedName: "n",
                    size: "100",
                    mimeType: "text/plain",
                    iv: "abcdefghijklmnop",
                    chunkSize: null,
                    chunkCount: 1,
                },
            ],
        })

        const data = await expectData(await GET_METADATA(apiRequest("GET", "/api/v1/drop/drop-1"), params(drop)))

        expectSnakeCase(data)
        expect(data).toMatchObject({ custom_key: true, custom_key_iv: "abcdefghijklmnop" })
    })

    it.each<[DropUnavailableReason, number, string]>([
        ["missing", 404, "NOT_FOUND"],
        ["restricted", 404, "NOT_FOUND"],
        ["not_ready", 409, "DROP_NOT_READY"],
        ["disabled", 403, "DROP_DISABLED"],
        ["expired", 410, "DROP_EXPIRED"],
        ["limit_reached", 410, "DOWNLOAD_LIMIT_REACHED"],
        ["taken_down", 410, "TAKEN_DOWN"],
    ])("refuses a %s drop with %i %s", async (reason, status, code) => {
        h.getPublicDropMetadata.mockRejectedValue(new DropUnavailableError(reason))
        await expectError(await GET_METADATA(apiRequest("GET", "/api/v1/drop/drop-1"), params(drop)), status, { code })
    })

    it("answers an unknown drop with 404", async () => {
        h.getPublicDropMetadata.mockResolvedValue(null)
        await expectError(await GET_METADATA(apiRequest("GET", "/api/v1/drop/x"), params({ id: "x" })), 404, {
            code: "NOT_FOUND",
        })
    })
})

describe("PATCH /api/v1/drop/:id", () => {
    it("rejects an unknown action against the action parameter", async () => {
        const response = await PATCH(apiRequest("PATCH", "/api/v1/drop/drop-1?action=explode"), params(drop))
        await expectError(response, 400, { code: "VALIDATION_ERROR", fields: ["action"] })
        expect(response.headers.get("X-Request-Id")).toMatch(/^req_/)
    })

    it("completes a drop without a body", async () => {
        const data = await expectData(
            await PATCH(apiRequest("PATCH", "/api/v1/drop/drop-1?action=complete"), params(drop)),
        )
        expect(data).toEqual({ id: "drop-1", upload_complete: true })
    })

    it("finishes multipart uploads from a snake_case body", async () => {
        const data = await expectData(
            await PATCH(
                apiRequest("PATCH", "/api/v1/drop/drop-1?action=finish", {
                    files: [{ file_id: "file-1", chunks: [{ chunk_index: 0, etag: '"e"' }] }],
                }),
                params(drop),
            ),
        )

        expect(data).toEqual({ id: "drop-1", upload_complete: true })
        expect(h.DropService.finishDrop).toHaveBeenCalledWith(
            "drop-1",
            [{ fileId: "file-1", chunks: [{ chunkIndex: 0, etag: '"e"' }] }],
            expect.objectContaining({ userId: "user-1" }),
        )
    })

    it("names the offending nested field of a finish body", async () => {
        await expectError(
            await PATCH(
                apiRequest("PATCH", "/api/v1/drop/drop-1?action=finish", { files: [{ file_id: "f", chunks: [] }] }),
                params(drop),
            ),
            400,
            { code: "VALIDATION_ERROR", fields: ["files.0.chunks"] },
        )
    })

    it("sets the disabled state when given, and flips it otherwise", async () => {
        h.DropService.setDropDisabled.mockResolvedValue(true)
        const set = await expectData(
            await PATCH(apiRequest("PATCH", "/api/v1/drop/drop-1?action=toggle", { disabled: true }), params(drop)),
        )
        expect(set).toEqual({ id: "drop-1", disabled: true })
        expect(h.DropService.setDropDisabled).toHaveBeenCalledWith("drop-1", expect.anything(), true, {
            standaloneOnly: true,
        })

        h.DropService.toggleDrop.mockResolvedValue(false)
        const flipped = await expectData(
            await PATCH(apiRequest("PATCH", "/api/v1/drop/drop-1?action=toggle"), params(drop)),
        )
        expect(flipped).toEqual({ id: "drop-1", disabled: false })
    })
})

describe("/api/v1/drop/:id/recipients", () => {
    it("lists recipients without their tokens", async () => {
        h.DropService.listRecipients.mockResolvedValue([
            {
                id: "r1",
                email: "a@example.com",
                label: null,
                maxDownloads: 3,
                downloads: 1,
                expiresAt: null,
                revokedAt: null,
                lastAccessAt: created,
                createdAt: created,
            },
        ])

        const { data } = await expectList(
            await LIST_RECIPIENTS(apiRequest("GET", "/api/v1/drop/drop-1/recipients"), params(drop)),
        )
        expectSnakeCase(data)
        expect(data[0]).toMatchObject({ id: "r1", max_downloads: 3, last_access_at: created.toISOString() })
        expect(JSON.stringify(data)).not.toContain("token")
    })

    it("adds recipients with 201 and shows each access token once", async () => {
        h.DropService.addRecipients.mockResolvedValue([{ id: "r1", email: "a@example.com", label: null, token: "tok" }])

        const data = await expectData<unknown[]>(
            await ADD_RECIPIENTS(
                apiRequest("POST", "/api/v1/drop/drop-1/recipients", {
                    recipients: [{ email: "a@example.com", max_downloads: 3, expires_at: "2026-02-01T00:00:00.000Z" }],
                    notify: true,
                }),
                params(drop),
            ),
            201,
        )

        expect(data).toEqual([{ id: "r1", email: "a@example.com", label: null, access_token: "tok" }])
        expect(h.DropService.addRecipients).toHaveBeenCalledWith(
            expect.anything(),
            "drop-1",
            [{ email: "a@example.com", label: null, maxDownloads: 3, expiresAt: new Date("2026-02-01T00:00:00.000Z") }],
            { restrict: undefined, notify: true },
        )
    })

    it("answers 200 when the request only changes the restriction", async () => {
        h.DropService.addRecipients.mockResolvedValue([])
        const data = await expectData(
            await ADD_RECIPIENTS(
                apiRequest("POST", "/api/v1/drop/drop-1/recipients", { restrict: true }),
                params(drop),
            ),
        )
        expect(data).toEqual([])
    })

    it("requires a recipient or a restriction change", async () => {
        await expectError(
            await ADD_RECIPIENTS(apiRequest("POST", "/api/v1/drop/drop-1/recipients", {}), params(drop)),
            400,
            {
                code: "VALIDATION_ERROR",
                fields: ["recipients"],
            },
        )
    })

    it("answers a revocation with { id, revoked: true }", async () => {
        const data = await expectData(
            await REVOKE_RECIPIENT(
                apiRequest("DELETE", "/api/v1/drop/drop-1/recipients/r1"),
                params({ id: "drop-1", recipientId: "r1" }),
            ),
        )
        expect(data).toEqual({ id: "r1", revoked: true })
    })
})
