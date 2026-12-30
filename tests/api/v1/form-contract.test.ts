/**
 * Contract tests for the Form routes: snake_case bodies in and out, the
 * envelope on every answer, 201 on create, and { id, deleted } on DELETE.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DELETE, GET as GET_PUBLIC, PATCH } from "@/app/api/v1/form/[id]/route"
import { GET as LIST_SUBMISSIONS } from "@/app/api/v1/form/[id]/submission/route"
import { POST as SUBMIT } from "@/app/api/v1/form/[id]/submit/route"
import { POST as UNLOCK } from "@/app/api/v1/form/[id]/unlock/route"
import { DELETE as REVOKE_UPLOAD, POST as OPEN_UPLOAD } from "@/app/api/v1/form/[id]/upload-token/route"
import { GET as LIST_FORMS } from "@/app/api/v1/form/route"
import {
    DELETE as DELETE_SUBMISSION,
    GET as GET_SUBMISSION,
    PATCH as MARK_READ,
} from "@/app/api/v1/form/submission/[sid]/route"
import { requireTurnstile } from "@/lib/auth/turnstile"
import { ForbiddenError, GoneError, ValidationError } from "@/lib/errors"
import { rateLimit } from "@/lib/infra/rate-limit"
import { apiRequest, expectData, expectError, expectList, expectSnakeCase, params } from "@/tests/helpers/api"

const h = vi.hoisted(() => ({
    FormService: {
        listForms: vi.fn(),
        countCurrentMonthSubmissions: vi.fn(),
        getPublicForm: vi.fn(),
        updateForm: vi.fn(),
        toggleForm: vi.fn(),
        setFormDisabled: vi.fn(),
        deleteForm: vi.fn(),
        listSubmissions: vi.fn(),
        recordSubmission: vi.fn(),
        getSubmission: vi.fn(),
        markSubmissionRead: vi.fn(),
        deleteSubmission: vi.fn(),
    },
    stageFormUpload: vi.fn(),
    revokeFormStagingUpload: vi.fn(),
}))

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => ({
        userId: "user-1",
        organizationId: null,
        orgRole: null,
    })),
)
vi.mock("next/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("next/server")>()),
    after: vi.fn(),
}))
vi.mock("@/lib/services/form/service", () => ({ FormService: h.FormService }))
vi.mock("@/lib/services/form/entitlements", () => ({
    getFormOwnerEntitlements: vi.fn().mockResolvedValue({
        limits: { forms: 3, submissionsPerMonth: 100, retentionDays: 30 },
    }),
}))
vi.mock("@/lib/services/form/notifications", () => ({ notifyFormSubmission: vi.fn() }))
vi.mock("@/lib/services/form/staging", () => ({
    assertFormOpenForUploads: vi.fn(),
    stageFormUpload: h.stageFormUpload,
}))
vi.mock("@/lib/services/form/upload", () => ({ revokeFormStagingUpload: h.revokeFormStagingUpload }))
vi.mock("@/lib/auth/turnstile", () => ({ requireTurnstile: vi.fn() }))
vi.mock("@/lib/infra/rate-limit", () => ({
    getClientIp: vi.fn().mockResolvedValue("203.0.113.1"),
    rateLimit: vi.fn().mockResolvedValue(null),
}))

const FORM_ID = "a1b2c3d4"
const SUBMISSION_ID = "abcdefghijklmn"
const form = { id: FORM_ID }
const created = new Date("2026-01-01T00:00:00.000Z")
const publicKey = "A".repeat(87)

const publicForm = {
    id: FORM_ID,
    title: "Intake",
    description: null,
    schema: { version: 1, title: "Intake", fields: [] },
    fieldCount: 0,
    publicKey,
    customKey: false,
    salt: null,
    customKeyData: null,
    customKeyIv: null,
    active: true,
    hideBranding: false,
    closesAt: null,
    allowFileUploads: true,
    maxFileSizeOverride: null,
}

beforeEach(() => {
    h.FormService.getPublicForm.mockResolvedValue(publicForm)
})

describe("GET /api/v1/form", () => {
    it("passes include_deleted through and reports the plan in meta", async () => {
        h.FormService.listForms.mockResolvedValue({ forms: [], total: 0 })
        h.FormService.countCurrentMonthSubmissions.mockResolvedValue(7)

        const { meta } = await expectList(
            await LIST_FORMS(apiRequest("GET", "/api/v1/form?include_deleted=true&limit=10")),
        )

        expect(h.FormService.listForms).toHaveBeenCalledWith(expect.anything(), {
            limit: 10,
            offset: 0,
            includeDeleted: true,
        })
        expect(meta.plan).toEqual({
            forms_limit: 3,
            submissions_per_month: 100,
            submissions_used_current_month: 7,
            retention_days: 30,
        })
    })

    it("rejects an ambiguous flag value", async () => {
        await expectError(await LIST_FORMS(apiRequest("GET", "/api/v1/form?include_deleted=1")), 400, {
            code: "VALIDATION_ERROR",
            fields: ["include_deleted"],
        })
    })
})

describe("/api/v1/form/:id", () => {
    it("returns the public form in the envelope, in snake_case", async () => {
        const data = await expectData(await GET_PUBLIC(apiRequest("GET", `/api/v1/form/${FORM_ID}`), params(form)))
        expect(data).toMatchObject({ id: FORM_ID, public_key: publicKey, allow_file_uploads: true })
        const { schema: _documentPassedThroughAsIs, ...fields } = data
        expectSnakeCase(fields)
    })

    it("reports a taken-down form as 410 TAKEN_DOWN and a malformed id against its parameter", async () => {
        h.FormService.getPublicForm.mockRejectedValue(new GoneError("Form has been taken down", "TAKEN_DOWN"))
        await expectError(await GET_PUBLIC(apiRequest("GET", `/api/v1/form/${FORM_ID}`), params(form)), 410, {
            code: "TAKEN_DOWN",
        })

        await expectError(await GET_PUBLIC(apiRequest("GET", "/api/v1/form/NOPE"), params({ id: "NOPE" })), 400, {
            code: "VALIDATION_ERROR",
            fields: ["id"],
        })
    })

    it("updates from a snake_case body", async () => {
        h.FormService.updateForm.mockResolvedValue({ id: FORM_ID, updatedAt: created })

        const data = await expectData(
            await PATCH(
                apiRequest("PATCH", `/api/v1/form/${FORM_ID}`, { max_submissions: 10, hide_branding: true }),
                params(form),
            ),
        )

        expect(data).toEqual({ id: FORM_ID, updated_at: created.toISOString() })
        expect(h.FormService.updateForm).toHaveBeenCalledWith(FORM_ID, expect.anything(), {
            maxSubmissions: 10,
            hideBranding: true,
        })
    })

    it("names each password field a password-protected update is missing", async () => {
        await expectError(
            await PATCH(apiRequest("PATCH", `/api/v1/form/${FORM_ID}`, { custom_key: true }), params(form)),
            400,
            { code: "VALIDATION_ERROR", fields: ["salt", "custom_key_data", "custom_key_iv", "custom_key_verifier"] },
        )
    })

    it("sets the disabled state when given, flips it otherwise, and rejects unknown actions", async () => {
        h.FormService.setFormDisabled.mockResolvedValue(true)
        const set = await expectData(
            await PATCH(apiRequest("PATCH", `/api/v1/form/${FORM_ID}?action=toggle`, { disabled: true }), params(form)),
        )
        expect(set).toEqual({ id: FORM_ID, disabled: true })

        h.FormService.toggleForm.mockResolvedValue(false)
        const flipped = await expectData(
            await PATCH(apiRequest("PATCH", `/api/v1/form/${FORM_ID}?action=toggle`), params(form)),
        )
        expect(flipped).toEqual({ id: FORM_ID, disabled: false })

        await expectError(
            await PATCH(apiRequest("PATCH", `/api/v1/form/${FORM_ID}?action=archive`), params(form)),
            400,
            {
                code: "VALIDATION_ERROR",
                fields: ["action"],
            },
        )
    })

    it("answers DELETE with the deleted id", async () => {
        const data = await expectData(await DELETE(apiRequest("DELETE", `/api/v1/form/${FORM_ID}`), params(form)))
        expect(data).toEqual({ id: FORM_ID, deleted: true })
    })
})

describe("submissions", () => {
    it("lists submissions with their ciphertext on request", async () => {
        h.FormService.listSubmissions.mockResolvedValue({
            total: 1,
            submissions: [
                {
                    id: SUBMISSION_ID,
                    createdAt: created,
                    readAt: null,
                    hasAttachedDrop: false,
                    attachedDropId: null,
                    payload: { ephemeralPubKey: publicKey, iv: "I".repeat(16), encryptedPayload: "ct" },
                },
            ],
        })

        const { data } = await expectList(
            await LIST_SUBMISSIONS(
                apiRequest("GET", `/api/v1/form/${FORM_ID}/submission?include=payload&unread_only=true`),
                params(form),
            ),
        )

        expectSnakeCase(data)
        expect(data[0]).toMatchObject({ id: SUBMISSION_ID, encrypted_payload: "ct" })
        expect(h.FormService.listSubmissions).toHaveBeenCalledWith(FORM_ID, expect.anything(), {
            limit: 50,
            offset: 0,
            unreadOnly: true,
            includePayload: true,
        })
    })

    it("records a submission with 201, mapping the attachment manifest", async () => {
        h.FormService.recordSubmission.mockResolvedValue({ id: SUBMISSION_ID, createdAt: created })

        const data = await expectData(
            await SUBMIT(
                apiRequest("POST", `/api/v1/form/${FORM_ID}/submit`, {
                    ephemeral_pub_key: publicKey,
                    iv: "I".repeat(16),
                    encrypted_payload: "ciphertext",
                    attached_drop_id: "drop-1",
                    attachment_upload_token: "T".repeat(43),
                    attachment_manifest: [{ field_id: "q1", file_id: "f1", size: 10, mime_type: "text/plain" }],
                }),
                params(form),
            ),
            201,
        )

        expect(data).toEqual({ id: SUBMISSION_ID, created_at: created.toISOString() })
        expect(h.FormService.recordSubmission).toHaveBeenCalledWith(
            FORM_ID,
            expect.objectContaining({
                ephemeralPubKey: publicKey,
                attachedDropId: "drop-1",
                attachmentManifest: [{ fieldId: "q1", fileId: "f1", size: 10, mimeType: "text/plain" }],
            }),
            expect.anything(),
        )
    })

    it("reads, marks read and deletes one submission", async () => {
        h.FormService.getSubmission.mockResolvedValue({
            id: SUBMISSION_ID,
            ephemeralPubKey: publicKey,
            iv: "I".repeat(16),
            encryptedPayload: "ct",
            attachedDropId: null,
            createdAt: created,
            readAt: null,
        })
        const sid = params({ sid: SUBMISSION_ID })

        const one = await expectData(
            await GET_SUBMISSION(apiRequest("GET", `/api/v1/form/submission/${SUBMISSION_ID}`), sid),
        )
        expectSnakeCase(one)

        h.FormService.markSubmissionRead.mockResolvedValue(created)
        const read = await expectData(
            await MARK_READ(apiRequest("PATCH", `/api/v1/form/submission/${SUBMISSION_ID}`), sid),
        )
        expect(read).toEqual({ id: SUBMISSION_ID, read_at: created.toISOString() })

        const deleted = await expectData(
            await DELETE_SUBMISSION(apiRequest("DELETE", `/api/v1/form/submission/${SUBMISSION_ID}`), sid),
        )
        expect(deleted).toEqual({ id: SUBMISSION_ID, deleted: true })

        await expectError(
            await GET_SUBMISSION(apiRequest("GET", "/api/v1/form/submission/x"), params({ sid: "x" })),
            400,
            {
                code: "VALIDATION_ERROR",
                fields: ["sid"],
            },
        )
    })
})

describe("password and attachment flows", () => {
    it("unlocks a protected form, words a wrong proof for the respondent, and refuses an open form", async () => {
        const unlock = (body: unknown) =>
            UNLOCK(apiRequest("POST", `/api/v1/form/${FORM_ID}/unlock`, body), params(form))

        h.FormService.getPublicForm.mockResolvedValue({ ...publicForm, customKey: true })
        expect(await expectData(await unlock({ custom_key_proof: "proof" }))).toEqual({ schema: publicForm.schema })

        h.FormService.getPublicForm.mockRejectedValue(new ForbiddenError("Invalid custom key proof"))
        await expectError(await unlock({ custom_key_proof: "wrong" }), 403, {
            code: "FORBIDDEN",
            message: "Invalid form password",
        })

        h.FormService.getPublicForm.mockResolvedValue(publicForm)
        await expectError(await unlock({ custom_key_proof: "proof" }), 400, { code: "INVALID_REQUEST" })

        await expectError(await unlock({ customKeyProof: "proof" }), 400, { code: "VALIDATION_ERROR" })
    })

    it("opens an upload with 201 from a snake_case manifest", async () => {
        h.stageFormUpload.mockResolvedValue({ dropId: "drop-1", uploadToken: "T".repeat(43), expiresAt: null })

        const data = await expectData(
            await OPEN_UPLOAD(
                apiRequest("POST", `/api/v1/form/${FORM_ID}/upload-token`, {
                    iv: "I".repeat(16),
                    files: [{ field_id: "q1", size: 10, mime_type: "text/plain" }],
                    turnstile_token: "captcha",
                }),
                params(form),
            ),
            201,
        )

        expect(data).toEqual({ drop_id: "drop-1", upload_token: "T".repeat(43), expires_at: null })
        expect(h.stageFormUpload).toHaveBeenCalledWith(FORM_ID, {
            iv: "I".repeat(16),
            files: [{ fieldId: "q1", size: 10, mimeType: "text/plain" }],
        })
    })

    it("charges the form's shared upload budget only for requests that passed the challenge", async () => {
        const open = (body: unknown) =>
            OPEN_UPLOAD(apiRequest("POST", `/api/v1/form/${FORM_ID}/upload-token`, body), params(form))
        const upload = {
            iv: "I".repeat(16),
            files: [{ field_id: "q1", size: 10, mime_type: "text/plain" }],
            turnstile_token: "captcha",
        }
        const chargedLimits = () => vi.mocked(rateLimit).mock.calls.map(([key]) => key)
        vi.mocked(rateLimit).mockClear()

        await expectError(await open({}), 400, { code: "VALIDATION_ERROR" })
        vi.mocked(requireTurnstile).mockRejectedValueOnce(new ValidationError("Bot verification failed"))
        await expectError(await open(upload), 400, { code: "VALIDATION_ERROR" })
        expect(chargedLimits()).toEqual(["formSubmit", "formSubmit"])

        h.stageFormUpload.mockResolvedValue({ dropId: "drop-1", uploadToken: "T".repeat(43), expiresAt: null })
        await expectData(await open(upload), 201)
        expect(chargedLimits()).toEqual(["formSubmit", "formSubmit", "formSubmit", "formUploadTarget"])
    })

    it("revokes an upload with its token, answering with the staging drop's id", async () => {
        const revoke = (headers?: HeadersInit) =>
            REVOKE_UPLOAD(
                apiRequest("DELETE", `/api/v1/form/${FORM_ID}/upload-token`, undefined, headers),
                params(form),
            )

        await expectError(await revoke(), 401, { code: "UNAUTHORIZED" })

        h.revokeFormStagingUpload.mockResolvedValue(null)
        await expectError(await revoke({ "x-upload-token": "T".repeat(43) }), 404, { code: "NOT_FOUND" })

        h.revokeFormStagingUpload.mockResolvedValue("drop-1")
        expect(await expectData(await revoke({ "x-upload-token": "T".repeat(43) }))).toEqual({
            id: "drop-1",
            deleted: true,
        })
    })
})
