import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { FormResponsesClient } from "@/components/form/dashboard/responses"
import type { SubmissionMeta } from "@/components/form/dashboard/responses/shared"
import { SubmissionDetail } from "@/components/form/dashboard/responses/submission-detail"
import { useResponses } from "@/components/form/dashboard/responses/use-responses"

const responseMocks = vi.hoisted(() => ({
    decryptFromSubmission: vi.fn(),
    fetchWrappedFormKey: vi.fn(),
}))

vi.mock("@/components/vault/vault-provider", () => ({
    useVault: () => ({
        getVaultKey: () => ({ type: "secret" }),
        getOrgVaultKeyHandle: vi.fn(),
    }),
}))
vi.mock("@/lib/vault/form-keys.client", () => ({
    fetchWrappedFormKey: responseMocks.fetchWrappedFormKey,
}))
vi.mock("@/lib/vault/crypto", () => ({
    unwrapVaultPayload: vi.fn().mockResolvedValue(new ArrayBuffer(32)),
    arrayBufferToBase64Url: vi.fn().mockReturnValue("private-key"),
}))
vi.mock("@/lib/crypto/asymmetric", () => ({
    decryptFromSubmission: responseMocks.decryptFromSubmission,
}))
vi.mock("@/actions/form", () => ({
    deleteSubmissionAction: vi.fn(),
    toggleFormAction: vi.fn(),
    deleteFormAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
})

function row(id: string, readAt: string | null, attachedDropId: string | null = null) {
    return {
        id,
        created_at: "2026-07-15T10:00:00.000Z",
        read_at: readAt,
        has_attached_drop: attachedDropId !== null,
        attached_drop_id: attachedDropId,
        ephemeral_pub_key: "A".repeat(87),
        iv: "A".repeat(16),
        encrypted_payload: `cipher${id}`,
    }
}

function pageResponse(rows: ReturnType<typeof row>[]) {
    return new Response(JSON.stringify({ data: rows, meta: { total: rows.length } }), {
        status: 200,
        headers: { "content-type": "application/json" },
    })
}

describe("useResponses", () => {
    it("only PATCHes read state for unread responses", async () => {
        responseMocks.fetchWrappedFormKey.mockResolvedValue({ wrappedKey: "w", organizationId: null })
        responseMocks.decryptFromSubmission.mockResolvedValue(JSON.stringify({ answers: {} }))
        const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
            if (init?.method === "PATCH") return new Response("{}", { status: 200 })
            return pageResponse([row("readsubmission", "2026-07-15T11:00:00.000Z"), row("unreadsubmissi", null)])
        })
        vi.stubGlobal("fetch", fetchMock)

        const { result } = renderHook(() => useResponses("form_1", [], { total: 2, unread: 1, withAttachments: 0 }))
        await waitFor(() => expect(result.current.submissions).toHaveLength(2))

        act(() => result.current.markRead("readsubmission"))
        act(() => result.current.markRead("unreadsubmissi"))
        // Re-opening an already-marked response is free too.
        act(() => result.current.markRead("unreadsubmissi"))

        const patches = fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH")
        expect(patches.map(([url]) => url)).toEqual(["/api/v1/form/submission/unreadsubmissi"])
        expect(result.current.stats.unread).toBe(0)
    })

    it("reports rows that could not be decrypted during export instead of dropping them silently", async () => {
        responseMocks.fetchWrappedFormKey.mockResolvedValue({ wrappedKey: "w", organizationId: null })
        responseMocks.decryptFromSubmission.mockImplementation(
            async (_key: string, { encryptedPayload }: { encryptedPayload: string }) =>
                encryptedPayload === "cipherbrokensubmissi" ? "{" : JSON.stringify({ answers: { name: "Ada" } }),
        )
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => pageResponse([row("goodsubmission", null), row("brokensubmissi", null)])),
        )

        const { result } = renderHook(() => useResponses("form_1", [], { total: 2, unread: 2, withAttachments: 0 }))
        await waitFor(() => expect(Object.keys(result.current.decoded)).toHaveLength(2))

        const exported = await result.current.ensureAllDecrypted()
        expect(exported.rows.map((r) => r.id)).toEqual(["goodsubmission"])
        expect(exported.failed).toBe(1)
    })
})

describe("FormResponsesClient", () => {
    function renderResponses(rows: ReturnType<typeof row>[], stats: { total: number; unread: number }) {
        responseMocks.fetchWrappedFormKey.mockResolvedValue({ wrappedKey: "w", organizationId: null })
        responseMocks.decryptFromSubmission.mockResolvedValue(JSON.stringify({ answers: { name: "Ada" } }))
        render(
            <FormResponsesClient
                form={{
                    id: "form_1",
                    title: "Intake",
                    description: null,
                    active: true,
                    disabledByUser: false,
                    takenDown: false,
                    submissionsCount: stats.total,
                    maxSubmissions: null,
                    closesAt: null,
                    allowFileUploads: false,
                    createdAt: "2026-07-15T10:00:00.000Z",
                    hasOwnerKey: true,
                    fields: [{ id: "name", label: "Name", type: "short_text" }],
                }}
                submissions={rows.map((r) => ({
                    id: r.id,
                    createdAt: r.created_at,
                    readAt: r.read_at,
                    hasAttachedDrop: r.has_attached_drop,
                }))}
                stats={{ ...stats, withAttachments: 0 }}
            />,
        )
    }

    it("offers another try when the first page fails to load, instead of a spinner", async () => {
        const rows = [row("firstsubmissio", "2026-07-15T11:00:00.000Z")]
        const fetchMock = vi.fn(async () => new Response("{}", { status: 503 }))
        vi.stubGlobal("fetch", fetchMock)
        renderResponses(rows, { total: 1, unread: 0 })

        expect(await screen.findByText("Failed to load responses (503)")).toBeTruthy()
        expect(screen.queryByText(/Decrypting/)).toBeNull()

        // Opening the unloaded row explains the failure too.
        fireEvent.click(screen.getByRole("button", { name: /Open response/ }))
        expect(screen.getAllByText("Failed to load responses (503)")).toHaveLength(2)
        expect(screen.queryByText(/Decrypting/)).toBeNull()
        fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })

        fetchMock.mockImplementation(async () => pageResponse(rows))
        fireEvent.click(await screen.findByRole("button", { name: "Try again" }))

        expect(await screen.findByText("Ada")).toBeTruthy()
        expect(screen.queryByText("Failed to load responses (503)")).toBeNull()
        expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    })

    it("says that a filter covers only the loaded responses while more can be loaded", async () => {
        const rows = [row("readsubmission", "2026-07-15T11:00:00.000Z")]
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ data: rows, meta: { total: 250 } })),
        )
        renderResponses(rows, { total: 250, unread: 30 })
        expect(await screen.findByText("Ada")).toBeTruthy()

        fireEvent.click(screen.getByRole("button", { name: /Unread/ }))
        expect(screen.getByText("No matches in the loaded responses")).toBeTruthy()
        expect(screen.getByText("Load more responses to keep looking.")).toBeTruthy()

        // No response has a file, so loading more cannot find one.
        fireEvent.click(screen.getByRole("button", { name: /Files/ }))
        expect(screen.getByText("No matching responses")).toBeTruthy()
    })
})

describe("SubmissionDetail attachment link", () => {
    function renderDetail(meta: SubmissionMeta, dropId: string) {
        render(
            <SubmissionDetail
                fields={[]}
                meta={meta}
                decoded={{
                    status: "ready",
                    answers: {},
                    attachments: {
                        dropId,
                        key: "secret-key",
                        files: [{ fieldId: "f", fileId: "file1", name: "a.pdf", size: 1, mimeType: "application/pdf" }],
                    },
                }}
                position={{ index: 0, count: 1 }}
                hasPrev={false}
                hasNext={false}
                onPrev={vi.fn()}
                onNext={vi.fn()}
                onRetry={vi.fn()}
                onDelete={vi.fn()}
            />,
        )
    }

    const baseMeta = { id: "submission_1", createdAt: "2026-07-15T10:00:00.000Z", readAt: null, hasAttachedDrop: true }

    it("links to the drop the server attached", () => {
        renderDetail({ ...baseMeta, attachedDropId: "drop_real" }, "drop_real")
        expect(screen.getByRole("link", { name: /open drop/i }).getAttribute("href")).toBe("/d/drop_real#secret-key")
    })

    it("hides the link when the respondent-controlled dropId doesn't match", () => {
        renderDetail({ ...baseMeta, attachedDropId: "drop_real" }, "someone_elses_drop")
        expect(screen.queryByRole("link", { name: /open drop/i })).toBeNull()
        expect(screen.getByText("a.pdf")).toBeTruthy()
    })
})
