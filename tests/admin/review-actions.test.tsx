import { fireEvent, render, screen } from "@testing-library/react"
import type { ComponentProps } from "react"
import { beforeAll, describe, expect, it, vi } from "vitest"

import { ReviewActions } from "@/components/admin/report-review/review-actions"

type Props = ComponentProps<typeof ReviewActions>

const TAKEDOWN_WARNING = /Owner will receive email notification and \+1 TOS strike/
const REPEAT_NOTE = "This action was already taken. Saving the review does not repeat it."

const user = {
    id: "user_1",
    email: "owner@example.com",
    tosViolations: 1,
    banned: false,
    banAliasCreation: false,
    banFileUpload: false,
    isAdmin: false,
}

const alias = {
    id: "alias_1",
    email: "bad@anon.li",
    active: true,
    takenDownAt: null,
    emailsReceived: 0,
    emailsBlocked: 0,
    createdAt: new Date(),
    user,
}

function renderActions({ report, ...props }: Omit<Partial<Props>, "report"> & { report?: Partial<Props["report"]> }) {
    return render(
        <ReviewActions
            report={{
                id: "report_1",
                serviceType: "alias",
                resourceId: "bad@anon.li",
                reason: "spam",
                description: "Spam",
                contactEmail: null,
                decryptionKey: null,
                reporterIp: "0123456789abcdef",
                status: "pending",
                reviewNotes: null,
                actionTaken: null,
                createdAt: new Date(),
                reviewedAt: null,
                reviewedBy: null,
                ...report,
            }}
            alias={alias}
            newStatus="resolved"
            setNewStatus={vi.fn()}
            actionTaken=""
            onActionChange={vi.fn()}
            ownerReason=""
            setOwnerReason={vi.fn()}
            reviewNotes=""
            setReviewNotes={vi.fn()}
            {...props}
        />,
    )
}

beforeAll(() => {
    // Radix Select uses both; jsdom has neither.
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            unobserve() {}
            disconnect() {}
        },
    )
    Element.prototype.scrollIntoView = vi.fn()
})

describe("ReviewActions", () => {
    it("shows only the label of the chosen status and action", () => {
        renderActions({ actionTaken: "takedown" })

        expect(screen.getByRole("combobox", { name: "Status" }).textContent).toBe("Resolved")
        expect(screen.getByRole("combobox", { name: "Action Taken" }).textContent).toBe("Content taken down")
    })

    it("warns about the email and the strike of a new takedown", () => {
        renderActions({ actionTaken: "takedown" })

        expect(screen.getByText(TAKEDOWN_WARNING)).toBeTruthy()
        expect(screen.getByLabelText("Reason (shown to the owner)")).toBeTruthy()
        expect(screen.queryByText(REPEAT_NOTE)).toBeNull()
    })

    it("promises no email when the content has no owner", () => {
        renderActions({ actionTaken: "takedown", alias: { ...alias, user: null } })

        expect(screen.getByText(/There is no owner to notify/)).toBeTruthy()
        expect(screen.queryByText(TAKEDOWN_WARNING)).toBeNull()
    })

    it.each(["takedown", "warning", "ban"])("does not announce the recorded %s again", (action) => {
        const { container } = renderActions({
            report: { status: "resolved", actionTaken: action },
            actionTaken: action,
        })

        expect(screen.getByText(REPEAT_NOTE)).toBeTruthy()
        expect(container.textContent).not.toMatch(/Owner will receive|User will be blocked/)
        expect(screen.queryByLabelText("Reason (shown to the owner)")).toBeNull()
    })

    it("announces an action that differs from the recorded one", () => {
        renderActions({ report: { status: "resolved", actionTaken: "warning" }, actionTaken: "takedown" })

        expect(screen.getByText(TAKEDOWN_WARNING)).toBeTruthy()
    })

    it.each([
        ["alias", "creating aliases"],
        ["drop", "uploading files and creating forms"],
        ["form", "uploading files and creating forms"],
    ])("describes what a ban blocks (%s report)", (serviceType, scope) => {
        renderActions({ report: { serviceType }, drop: { user } as Props["drop"], form: { user } as Props["form"] })
        fireEvent.keyDown(screen.getByRole("combobox", { name: "Action Taken" }), { key: "Enter" })

        expect(screen.getByRole("option", { name: /User banned/ }).textContent).toContain(`Blocked from ${scope}`)
    })
})
