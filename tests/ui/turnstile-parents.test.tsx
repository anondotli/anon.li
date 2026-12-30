/**
 *
 * Turnstile shows its own failure state and retries by itself. A form that
 * replaces the widget as soon as it reports an error would restart the
 * challenge forever and never show why.
 */
import { act, fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps, ReactElement } from "react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams("service=alias&id=spam@anon.li"),
    useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("@/lib/auth/client", () => ({ authClient: {} }))
vi.mock("@/actions/session", () => ({ requestPasswordResetAction: vi.fn() }))
vi.mock("@/actions/recipient-verification", () => ({ verifyRecipientByTokenAction: vi.fn() }))
vi.mock("@/hooks/use-file-drop", () => ({
    useFileDrop: () => ({ droppedFiles: null, setDroppedFiles: vi.fn() }),
}))
vi.mock("@/hooks/use-drop-upload", () => ({
    useDropUpload: () => ({
        files: [new File(["hello"], "hello.txt", { type: "text/plain" })],
        setFiles: vi.fn(),
        progress: null,
        shareUrl: null,
        dropMeta: null,
        features: { noBranding: false, downloadNotifications: false, customKey: false },
        maxFileSize: 1024 * 1024,
        maxFiles: 5,
        maxExpiry: 3,
        isUploading: false,
        hasPendingFinalization: false,
        upload: vi.fn(),
        cancel: vi.fn(),
        prepareRetry: vi.fn(),
        retryFinalization: vi.fn(),
        reset: vi.fn(),
    }),
}))
vi.mock("@/components/ui/select", () => ({
    Select: ({ onValueChange }: { onValueChange: (value: string) => void }) => (
        <button type="button" onClick={() => onValueChange("spam")}>
            pick-spam
        </button>
    ),
    SelectContent: () => null,
    SelectItem: () => null,
    SelectTrigger: () => null,
    SelectValue: () => null,
}))
vi.mock("@/components/ui/turnstile", () => ({
    Turnstile: ({ onError }: { onError?: () => void }) => (
        <button type="button" onClick={onError}>
            Fail captcha
        </button>
    ),
}))

import { ResetPasswordContent } from "@/app/(auth)/reset/reset-password-content"
import { VerifyRecipientChallenge } from "@/app/(auth)/verify-recipient/verify-recipient-challenge"
import { LoginForm } from "@/components/auth/login-form"
import { FileUploader } from "@/components/drop/file-uploader"
import { FormSubmissionPage } from "@/components/form/public/submission-page"
import { ReportAbuseForm } from "@/components/shared/report-abuse-form"

const publicForm = {
    id: "form_1",
    title: "Feedback",
    description: null,
    schema: {
        version: 1,
        title: "Feedback",
        notifyOnSubmission: true,
        displayMode: "classic",
        fields: [{ id: "name", type: "short_text", label: "Name", required: false }],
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
} as ComponentProps<typeof FormSubmissionPage>["form"]

const enterEmail = () =>
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "user@example.com" } })

const forms: [string, ReactElement, submit: string, fill: () => void][] = [
    ["sign-in", <LoginForm key="f" />, "Send magic link", enterEmail],
    ["password reset", <ResetPasswordContent key="f" />, "Send reset link", enterEmail],
    ["recipient verification", <VerifyRecipientChallenge key="f" token="t" siteKey="k" />, "Verify Email", () => {}],
    ["guest Drop", <FileUploader key="f" guest userTier="guest" />, "Create Drop", () => {}],
    ["public Form", <FormSubmissionPage key="f" form={publicForm} />, "Send", () => {}],
    [
        "abuse report",
        <ReportAbuseForm key="f" />,
        "Submit Report",
        () => {
            // The second select is the reason; the first is the product.
            fireEvent.click(screen.getAllByText("pick-spam")[1]!)
            fireEvent.change(screen.getByLabelText("Description *"), {
                target: { value: "This alias is sending unsolicited bulk spam to many people." },
            })
        },
    ],
]

describe("a failing captcha keeps its widget", () => {
    it.each(forms)("%s", async (_name, form, submit, fill) => {
        render(form)
        fill()
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: submit }))
        })
        const widget = screen.getByRole("button", { name: "Fail captcha" })

        await act(async () => {
            fireEvent.click(widget)
        })

        expect(screen.getByRole("button", { name: "Fail captcha" })).toBe(widget)
    })
})
