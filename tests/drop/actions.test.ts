import { beforeEach, describe, expect, it, vi } from "vitest"

import { personalScope } from "@/lib/auth/ownership"
import { prisma } from "@/lib/prisma"

const auth = vi.fn()
const rateLimit = vi.fn()
const createDrop = vi.fn()
const addFile = vi.fn()
const rollbackProvisionedFile = vi.fn()
const finishDrop = vi.fn()
const addRecipients = vi.fn()
const revalidatePath = vi.fn()
const getAuthUserState = vi.fn()

vi.mock("@/lib/auth/session", () => ({
    getSession: auth,
}))

vi.mock("next/cache", () => ({
    revalidatePath,
}))

vi.mock("@/lib/infra/rate-limit", () => ({
    rateLimit,
    isRateLimitOutage: (limited: Response) => limited.status === 503,
    getClientIp: vi.fn().mockResolvedValue("127.0.0.1"),
    rateLimiters: {},
}))

vi.mock("@/lib/data/auth", () => ({
    getAuthUserState,
    getAuthApiKeyRecord: vi.fn().mockResolvedValue(null),
    getOrganizationSuspension: vi.fn().mockResolvedValue({ suspended: false }),
    touchApiKeyLastUsed: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/lib/services/drop/service", () => ({
    DropService: {
        createDrop,
        addFile,
        rollbackProvisionedFile,
        finishDrop,
        addRecipients,
    },
}))

vi.mock("@/lib/infra/storage", () => ({
    abortMultipartUpload: vi.fn(),
    buildMultipartUploadParts: vi.fn((encryptedSize: number, chunkSize: number, chunkCount: number) =>
        Array.from({ length: chunkCount }, (_, index) => ({
            partNumber: index + 1,
            contentLength:
                index === chunkCount - 1 ? encryptedSize - (chunkCount - 1) * (chunkSize + 16) : chunkSize + 16,
        })),
    ),
    getChunkPresignedUrls: vi.fn(),
    getPresignedDownloadUrl: vi.fn(),
}))

vi.mock("@/lib/drop/metadata", () => ({
    getPublicDropMetadata: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        userSecurity: {
            findUnique: vi.fn(),
        },
        dropOwnerKey: {
            updateMany: vi.fn(),
            create: vi.fn(),
            findUnique: vi.fn(),
        },
        drop: {
            deleteMany: vi.fn(),
            findUnique: vi.fn(),
        },
        organization: {
            findUnique: vi.fn(),
        },
        $queryRaw: vi.fn(),
        $transaction: vi.fn(),
    },
}))

describe("createDropAction", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        auth.mockResolvedValue({ user: { id: "user-123" } })
        getAuthUserState.mockResolvedValue({ id: "user-123", banned: false })
        rateLimit.mockResolvedValue(null)
        createDrop.mockResolvedValue({
            dropId: "drop-123",
            expiresAt: new Date("2026-04-15T00:00:00.000Z"),
        })
        ;(prisma.userSecurity.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "cmau000000000000000000001",
            vaultGeneration: 3,
        })
        ;(prisma.dropOwnerKey.updateMany as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 0 })
        ;(prisma.dropOwnerKey.create as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            id: "owner-key-1",
        })
        ;(prisma.dropOwnerKey.findUnique as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(null)
        ;(prisma.drop.deleteMany as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ count: 1 })
    })

    it("stores the wrapped owner key as part of drop creation", async () => {
        const { createDropAction } = await import("@/actions/drop")

        const result = await createDropAction({
            iv: "1234567890123456",
            fileCount: 1,
            wrappedKey: "wrapped-key-material",
            vaultId: "cmau000000000000000000001",
            vaultGeneration: 3,
        })

        expect(createDrop).toHaveBeenCalledWith(
            personalScope("user-123"),
            expect.objectContaining({
                iv: "1234567890123456",
                fileCount: 1,
            }),
        )
        expect(prisma.dropOwnerKey.updateMany).toHaveBeenCalledWith({
            where: {
                dropId: "drop-123",
                userId: "user-123",
                organizationId: null,
            },
            data: {
                wrappedKey: "wrapped-key-material",
                vaultGeneration: 3,
                organizationId: null,
                orgKeyGeneration: null,
            },
        })
        expect(prisma.dropOwnerKey.create).toHaveBeenCalledWith({
            data: {
                dropId: "drop-123",
                userId: "user-123",
                wrappedKey: "wrapped-key-material",
                vaultGeneration: 3,
                organizationId: null,
                orgKeyGeneration: null,
            },
        })
        expect(result).toEqual({
            dropId: "drop-123",
            expiresAt: "2026-04-15T00:00:00.000Z",
        })
    })

    it("rejects a key wrapped to a stale vault before creating the drop", async () => {
        const { createDropAction } = await import("@/actions/drop")

        const result = await createDropAction({
            iv: "1234567890123456",
            fileCount: 1,
            wrappedKey: "wrapped-key-material",
            vaultId: "cmau000000000000000000001",
            vaultGeneration: 2,
        })

        expect(result).toEqual({ error: "Vault generation mismatch", code: "CONFLICT" })
        expect(createDrop).not.toHaveBeenCalled()
        expect(prisma.dropOwnerKey.create).not.toHaveBeenCalled()
    })

    describe("in a team", () => {
        const teamDrop = {
            iv: "1234567890123456",
            fileCount: 1,
            wrappedKey: "wrapped-key-material",
            vaultId: "cmau000000000000000000001",
            vaultGeneration: 3,
        }
        const teamKey = { orgKeyGeneration: 2, orgKeyOrganizationId: "org-1" }
        const TEAM_CHANGED = { error: "Your active team changed. Reload and try again.", code: "CONFLICT" }

        beforeEach(() => {
            auth.mockResolvedValue({
                user: { id: "user-123" },
                activeOrganizationId: "org-1",
                activeOrgRole: "member",
            })
            vi.mocked(prisma.organization.findUnique).mockResolvedValue({ orgKeyGeneration: 2 } as never)
            vi.mocked(prisma.$transaction).mockImplementation(((write: (tx: typeof prisma) => unknown) =>
                write(prisma)) as never)
            vi.mocked(prisma.$queryRaw).mockResolvedValue([{ orgKeyGeneration: 2 }])
        })

        it("stores the key under the team generation it was wrapped to", async () => {
            const { createDropAction } = await import("@/actions/drop")

            await expect(createDropAction({ ...teamDrop, ...teamKey })).resolves.toMatchObject({
                dropId: "drop-123",
            })
            expect(prisma.dropOwnerKey.create).toHaveBeenCalledWith({
                data: expect.objectContaining({ organizationId: "org-1", orgKeyGeneration: 2 }),
            })
        })

        // Every team starts at generation 1, so another team's key can carry the right number.
        it.each([
            [
                "an older team key",
                { ...teamKey, orgKeyGeneration: 1 },
                { error: "Team encryption key changed — please retry", code: "ORG_KEY_GENERATION_MISMATCH" },
            ],
            ["another team's key at the same generation", { ...teamKey, orgKeyOrganizationId: "org-2" }, TEAM_CHANGED],
            ["a personal vault", {}, TEAM_CHANGED],
        ])("refuses a key wrapped to %s before creating the drop", async (_name, claimed, refusal) => {
            const { createDropAction } = await import("@/actions/drop")

            await expect(createDropAction({ ...teamDrop, ...claimed })).resolves.toEqual(refusal)
            expect(createDrop).not.toHaveBeenCalled()
            expect(prisma.dropOwnerKey.create).not.toHaveBeenCalled()
        })

        it("refuses a team's key once the personal workspace is active", async () => {
            auth.mockResolvedValue({ user: { id: "user-123" }, activeOrganizationId: null, activeOrgRole: null })
            const { createDropAction } = await import("@/actions/drop")

            await expect(createDropAction({ ...teamDrop, ...teamKey })).resolves.toEqual(TEAM_CHANGED)
            expect(createDrop).not.toHaveBeenCalled()
        })

        it("rolls the drop back and reports the mismatch when a rotation lands in between", async () => {
            vi.mocked(prisma.$queryRaw).mockResolvedValue([{ orgKeyGeneration: 3 }])
            const { createDropAction } = await import("@/actions/drop")

            await expect(createDropAction({ ...teamDrop, ...teamKey })).resolves.toMatchObject({
                code: "ORG_KEY_GENERATION_MISMATCH",
            })
            expect(prisma.drop.deleteMany).toHaveBeenCalledTimes(1)
            expect(prisma.dropOwnerKey.create).not.toHaveBeenCalled()
        })
    })

    it("rolls back the incomplete drop when owner key persistence fails", async () => {
        ;(prisma.dropOwnerKey.create as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("db failed"))

        const { createDropAction } = await import("@/actions/drop")

        const result = await createDropAction({
            iv: "1234567890123456",
            fileCount: 1,
            wrappedKey: "wrapped-key-material",
            vaultId: "cmau000000000000000000001",
            vaultGeneration: 3,
        })

        expect(prisma.drop.deleteMany).toHaveBeenCalledWith({
            where: {
                id: "drop-123",
                userId: "user-123",
                uploadComplete: false,
            },
        })
        expect(result).toEqual({
            error: "Failed to store drop encryption key",
        })
    })
})

describe("addDropRecipientsAction", () => {
    const recipients = [{ email: "r@example.com" }]

    beforeEach(() => {
        vi.clearAllMocks()
        auth.mockResolvedValue({ user: { id: "user-123" } })
        getAuthUserState.mockResolvedValue({ id: "user-123", banned: false })
        rateLimit.mockImplementation(async (key: string) =>
            key === "dropShareEmail" ? new Response(null, { status: 429 }) : null,
        )
        addRecipients.mockResolvedValue([])
    })

    it("limits only the requests that send email", async () => {
        const { addDropRecipientsAction } = await import("@/actions/drop")

        await expect(addDropRecipientsAction({ dropId: "drop-1", recipients, notify: true })).resolves.toEqual({
            error: "Too many share emails. Try again later, or add recipients without emailing them.",
        })
        expect(rateLimit).toHaveBeenCalledWith("dropShareEmail", "user-123")
        expect(addRecipients).not.toHaveBeenCalled()

        await expect(addDropRecipientsAction({ dropId: "drop-1", recipients })).resolves.toEqual({ recipients: [] })
        expect(addRecipients).toHaveBeenCalledTimes(1)
    })
})

describe("addFileToDropAction", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        auth.mockResolvedValue({ user: { id: "user-123" } })
        getAuthUserState.mockResolvedValue({ id: "user-123", banned: false })
        rateLimit.mockResolvedValue(null)
        addFile.mockResolvedValue({
            storageKey: "storage-key",
            s3UploadId: "upload-123",
            fileId: "file-123",
        })
    })

    it("threads exact encrypted part lengths into upload URL signing", async () => {
        const { addFileToDropAction } = await import("@/actions/drop")
        const { buildMultipartUploadParts, getChunkPresignedUrls } = await import("@/lib/infra/storage")
        ;(getChunkPresignedUrls as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            1: "https://r2.example/part-1",
            2: "https://r2.example/part-2",
        })

        const result = await addFileToDropAction({
            dropId: "drop-123",
            size: 104857632,
            encryptedName: "encrypted-name",
            iv: "1234567890123456",
            mimeType: "application/octet-stream",
            chunkCount: 2,
            chunkSize: 52428800,
        })

        expect(buildMultipartUploadParts).toHaveBeenCalledWith(104857632, 52428800, 2)
        expect(getChunkPresignedUrls).toHaveBeenCalledWith("storage-key", "upload-123", [
            { partNumber: 1, contentLength: 52428816 },
            { partNumber: 2, contentLength: 52428816 },
        ])
        expect(result.uploadUrls).toEqual({
            1: "https://r2.example/part-1",
            2: "https://r2.example/part-2",
        })
    })

    it("immediately releases the reservation when upload URL signing fails", async () => {
        const { addFileToDropAction } = await import("@/actions/drop")
        const { getChunkPresignedUrls } = await import("@/lib/infra/storage")
        ;(getChunkPresignedUrls as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(
            new Error("signing unavailable"),
        )

        const result = await addFileToDropAction({
            dropId: "drop-123",
            size: 104857632,
            encryptedName: "encrypted-name",
            iv: "1234567890123456",
            mimeType: "application/octet-stream",
            chunkCount: 2,
            chunkSize: 52428800,
        })

        expect(rollbackProvisionedFile).toHaveBeenCalledWith({
            storageKey: "storage-key",
            s3UploadId: "upload-123",
            fileId: "file-123",
        })
        expect(result).toMatchObject({ error: expect.any(String) })
    })
})
