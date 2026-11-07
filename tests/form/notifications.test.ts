/**
 * Form submission notifications: the user-controlled form title must not be
 * able to inject headers or plant clickable links/bidi tricks in the email.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { formFindUnique, sendFormSubmissionEmail } = vi.hoisted(() => ({
    formFindUnique: vi.fn(),
    sendFormSubmissionEmail: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({ prisma: { form: { findUnique: formFindUnique } } }))
vi.mock("@/lib/email/send", () => ({ sendFormSubmissionEmail }))
vi.mock("@/lib/data/organization", () => ({ getOrgAdminEmails: vi.fn() }))

import { notifyFormSubmission } from "@/lib/services/form/notifications"

describe("notifyFormSubmission", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        sendFormSubmissionEmail.mockResolvedValue({ success: true })
    })

    it("notifies the owner with the form's title and dashboard link", async () => {
        formFindUnique.mockResolvedValue({
            id: "form-1",
            title: "Contact",
            notifyAliasId: null,
            notifyEmailFallback: true,
            organizationId: null,
            user: { email: "owner@example.com" },
        })

        await notifyFormSubmission("form-1", "sub-1")

        expect(sendFormSubmissionEmail).toHaveBeenCalledExactlyOnceWith("owner@example.com", {
            formTitle: "Contact",
            submissionId: "sub-1",
            dashboardUrl: expect.stringMatching(/\/dashboard\/form\/form-1$/),
        })
    })
})
