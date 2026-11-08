import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ComponentProps } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { FormSubmissionPage } from "@/components/form/public/submission-page"

type PublicFormData = ComponentProps<typeof FormSubmissionPage>["form"]

vi.mock("@/components/ui/turnstile", () => ({
    Turnstile: ({ onVerify }: { onVerify: (token: string) => void }) => (
        <button type="button" onClick={() => onVerify("captcha-token")}>
            Complete captcha
        </button>
    ),
}))

vi.mock("@/lib/crypto/asymmetric", () => ({
    encryptForForm: vi.fn().mockResolvedValue({
        ephemeralPubKey: "A".repeat(87),
        iv: "I".repeat(16),
        encryptedPayload: "encrypted",
    }),
}))

vi.mock("@/lib/form/file-upload.client", () => ({
    uploadFormAttachments: vi.fn(),
}))

afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
})

describe("FormSubmissionPage Turnstile", () => {
    it("renders the captcha only after the user attempts to submit", async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValue(
                Response.json(
                    { data: { id: "s".repeat(14), created_at: "2026-01-01T00:00:00.000Z" } },
                    { status: 201 },
                ),
            )
        vi.stubGlobal("fetch", fetchMock)

        const { FormSubmissionPage } = await import("@/components/form/public/submission-page")
        const form: PublicFormData = {
            id: "form_1",
            title: "Feedback",
            description: null,
            schema: {
                version: 1,
                title: "Test form",
                notifyOnSubmission: true,
                displayMode: "classic",
                fields: [
                    {
                        id: "name",
                        type: "short_text",
                        label: "Name",
                        required: false,
                    },
                ],
                submitButtonText: "Send",
            },
            fieldCount: 1,
            publicKey: "public-key",
            active: true,
            hideBranding: true,
            closesAt: null,
            customKey: false,
            salt: null,
            customKeyData: null,
            customKeyIv: null,
            allowFileUploads: false,
        }

        render(<FormSubmissionPage form={form} />)

        expect(screen.queryByRole("link", { name: "anon.li Form" })).toBeNull()
        expect(screen.queryByRole("button", { name: "Complete captcha" })).toBeNull()

        fireEvent.click(screen.getByRole("button", { name: "Send" }))
        expect(fetchMock).not.toHaveBeenCalled()
        expect(screen.getByRole("button", { name: "Complete captcha" })).toBeTruthy()

        fireEvent.click(screen.getByRole("button", { name: "Complete captcha" }))
        await waitFor(() => {
            expect(screen.queryByRole("button", { name: "Complete captcha" })).toBeNull()
        })

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                "/api/v1/form/form_1/submit",
                expect.objectContaining({
                    credentials: "omit",
                    body: expect.stringContaining('"turnstile_token":"captcha-token"'),
                }),
            )
        })
    })
})
