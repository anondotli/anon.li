/**
 * Contract tests for /api/v1/recipient*: one recipient object from every
 * route, 201 on create and { id, deleted } on DELETE.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DELETE as REMOVE_PGP, PUT as SET_PGP } from "@/app/api/v1/recipient/[id]/pgp/route"
import { DELETE, GET as GET_ONE, PATCH } from "@/app/api/v1/recipient/[id]/route"
import { POST as RESEND } from "@/app/api/v1/recipient/[id]/verify/route"
import { GET, POST } from "@/app/api/v1/recipient/route"
import { NotFoundError } from "@/lib/errors"
import { apiRequest, expectData, expectError, expectList, params } from "@/tests/helpers/api"

const { RecipientService } = vi.hoisted(() => ({
    RecipientService: {
        getRecipients: vi.fn(),
        getRecipient: vi.fn(),
        addRecipient: vi.fn(),
        setAsDefault: vi.fn(),
        deleteRecipient: vi.fn(),
        resendVerification: vi.fn(),
        setPgpKey: vi.fn(),
        removePgpKey: vi.fn(),
        setPgpEncryptSubject: vi.fn(),
    },
}))

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => ({
        userId: "user-1",
        organizationId: null,
        orgRole: null,
    })),
)
vi.mock("@/lib/services/recipient", () => ({ RecipientService }))

const row = {
    id: "rec-1",
    email: "me@example.com",
    verified: true,
    isDefault: false,
    pgpFingerprint: null,
    pgpKeyName: null,
    pgpEncryptSubject: false,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    _count: { aliases: 4 },
}

const serialized = {
    id: "rec-1",
    email: "me@example.com",
    verified: true,
    is_default: false,
    pgp_fingerprint: null,
    pgp_key_name: null,
    pgp_encrypt_subject: false,
    alias_count: 4,
    created_at: "2026-01-01T00:00:00.000Z",
}

beforeEach(() => {
    RecipientService.getRecipients.mockResolvedValue([row])
    RecipientService.getRecipient.mockResolvedValue(row)
})

describe("/api/v1/recipient", () => {
    it("lists recipients as one complete page", async () => {
        const { data } = await expectList(await GET(apiRequest("GET", "/api/v1/recipient")))
        expect(data).toEqual([serialized])
    })

    it("creates a recipient with 201 and the full recipient object", async () => {
        const { _count: _unused, ...created } = row
        RecipientService.addRecipient.mockResolvedValue({ ...created, verified: false })

        const data = await expectData(
            await POST(apiRequest("POST", "/api/v1/recipient", { email: "me@example.com" })),
            201,
        )
        expect(data).toEqual({ ...serialized, verified: false, alias_count: 0 })
    })

    it("rejects an invalid email against its field", async () => {
        await expectError(await POST(apiRequest("POST", "/api/v1/recipient", { email: "nope" })), 400, {
            code: "VALIDATION_ERROR",
            fields: ["email"],
        })
    })
})

describe("/api/v1/recipient/:id", () => {
    it("returns the recipient, or 404", async () => {
        expect(
            await expectData(await GET_ONE(apiRequest("GET", "/api/v1/recipient/rec-1"), params({ id: "rec-1" }))),
        ).toEqual(serialized)

        RecipientService.getRecipient.mockRejectedValue(new NotFoundError("Recipient not found"))
        await expectError(await GET_ONE(apiRequest("GET", "/api/v1/recipient/x"), params({ id: "x" })), 404, {
            code: "NOT_FOUND",
        })
    })

    it("sets the default and answers with the re-read recipient (alias count included)", async () => {
        const data = await expectData(
            await PATCH(apiRequest("PATCH", "/api/v1/recipient/rec-1", { is_default: true }), params({ id: "rec-1" })),
        )
        expect(RecipientService.setAsDefault).toHaveBeenCalledWith(expect.anything(), "rec-1")
        expect(RecipientService.setPgpEncryptSubject).not.toHaveBeenCalled()
        expect(data.alias_count).toBe(4)
    })

    it("turns subject encryption on and off, and reports it on the recipient", async () => {
        RecipientService.getRecipient.mockResolvedValue({ ...row, pgpFingerprint: "ABCD", pgpEncryptSubject: true })
        const on = await expectData(
            await PATCH(
                apiRequest("PATCH", "/api/v1/recipient/rec-1", { pgp_encrypt_subject: true }),
                params({ id: "rec-1" }),
            ),
        )
        expect(RecipientService.setPgpEncryptSubject).toHaveBeenCalledWith(expect.anything(), "rec-1", true)
        expect(RecipientService.setAsDefault).not.toHaveBeenCalled()
        expect(on).toMatchObject({ id: "rec-1", pgp_encrypt_subject: true })

        await PATCH(
            apiRequest("PATCH", "/api/v1/recipient/rec-1", { pgp_encrypt_subject: false }),
            params({ id: "rec-1" }),
        )
        expect(RecipientService.setPgpEncryptSubject).toHaveBeenLastCalledWith(expect.anything(), "rec-1", false)
    })

    it("rejects a non-boolean pgp_encrypt_subject against its field", async () => {
        await expectError(
            await PATCH(
                apiRequest("PATCH", "/api/v1/recipient/rec-1", { pgp_encrypt_subject: "yes" }),
                params({ id: "rec-1" }),
            ),
            400,
            { code: "VALIDATION_ERROR", fields: ["pgp_encrypt_subject"] },
        )
        expect(RecipientService.setPgpEncryptSubject).not.toHaveBeenCalled()
    })

    it("answers DELETE with the deleted id", async () => {
        const data = await expectData(
            await DELETE(apiRequest("DELETE", "/api/v1/recipient/rec-1"), params({ id: "rec-1" })),
        )
        expect(data).toEqual({ id: "rec-1", deleted: true })
    })

    it("confirms a resent verification email", async () => {
        const data = await expectData(
            await RESEND(apiRequest("POST", "/api/v1/recipient/rec-1/verify"), params({ id: "rec-1" })),
        )
        expect(data).toEqual({ id: "rec-1", verification_sent: true })
    })

    it("answers PGP set and removal with the updated recipient", async () => {
        RecipientService.getRecipient.mockResolvedValue({ ...row, pgpFingerprint: "ABCD", pgpKeyName: "work" })
        const set = await expectData(
            await SET_PGP(
                apiRequest("PUT", "/api/v1/recipient/rec-1/pgp", { public_key: "-----BEGIN PGP...", name: "work" }),
                params({ id: "rec-1" }),
            ),
        )
        expect(set).toMatchObject({ id: "rec-1", pgp_fingerprint: "ABCD", pgp_key_name: "work" })
        expect(RecipientService.setPgpKey).toHaveBeenCalledWith(expect.anything(), "rec-1", "-----BEGIN PGP...", "work")

        RecipientService.getRecipient.mockResolvedValue(row)
        const removed = await expectData(
            await REMOVE_PGP(apiRequest("DELETE", "/api/v1/recipient/rec-1/pgp"), params({ id: "rec-1" })),
        )
        expect(removed).toMatchObject({ id: "rec-1", pgp_fingerprint: null, pgp_key_name: null })
    })

    it("requires a public key", async () => {
        await expectError(
            await SET_PGP(apiRequest("PUT", "/api/v1/recipient/rec-1/pgp", {}), params({ id: "rec-1" })),
            400,
            {
                code: "VALIDATION_ERROR",
                fields: ["public_key"],
            },
        )
    })
})
