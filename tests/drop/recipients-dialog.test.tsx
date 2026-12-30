import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    list: vi.fn(),
    add: vi.fn(),
    revoke: vi.fn(),
    events: vi.fn(),
    toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@/actions/drop", () => ({
    listDropRecipientsAction: mocks.list,
    addDropRecipientsAction: mocks.add,
    revokeDropRecipientAction: mocks.revoke,
    listDropAccessEventsAction: mocks.events,
}))

import { RecipientsDialog } from "@/components/drop/recipients-dialog"

const CONNECTION_ERROR = "Couldn't reach the server. Please try again."
const offline = new TypeError("Failed to fetch")
const drop = { id: "drop-1", customKey: false, keyString: "k".repeat(43), restrictToRecipients: false }
const recipient = {
    id: "recipient-1",
    email: "alice@example.com",
    label: null,
    downloads: 0,
    maxDownloads: null,
    lastAccessAt: null,
    revokedAt: null,
}

function renderDialog() {
    render(<RecipientsDialog drop={drop} origin="https://anon.li" canManage canViewLogs onClose={vi.fn()} />)
}

function openAccessLog() {
    const tab = screen.getByRole("tab", { name: "Access log" })
    fireEvent.mouseDown(tab, { button: 0 })
}

function addRecipients(emails: string) {
    fireEvent.click(screen.getByRole("switch", { name: "Email a link to each recipient" }))
    fireEvent.change(screen.getByLabelText("Add people (emails)"), { target: { value: emails } })
    fireEvent.click(screen.getByRole("button", { name: "Add" }))
}

function created(email: string, notified: boolean) {
    return { id: email, email, label: null, token: `${email}-token`, notified }
}

beforeEach(() => {
    vi.resetAllMocks()
    mocks.list.mockResolvedValue({ data: { recipients: [] } })
})

afterEach(() => cleanup())

describe("RecipientsDialog without a connection", () => {
    it("turns the restriction switch back off when saving it failed", async () => {
        mocks.add.mockRejectedValue(offline)
        renderDialog()
        const restrict = screen.getByRole("switch", { name: "Restrict to named recipients" })

        fireEvent.click(restrict)

        await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR))
        expect(restrict.getAttribute("aria-checked")).toBe("false")
        expect(mocks.toast.success).not.toHaveBeenCalled()
    })

    it("offers to load the access log again", async () => {
        mocks.events.mockRejectedValueOnce(offline).mockResolvedValueOnce({ data: { events: [] } })
        renderDialog()

        openAccessLog()
        fireEvent.click(await screen.findByRole("button", { name: "Try again" }))

        expect(await screen.findByText("No downloads recorded yet.")).toBeTruthy()
        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
    })

    it("reports failures to load, add and revoke recipients", async () => {
        mocks.list.mockRejectedValueOnce(offline)
        renderDialog()
        await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(1))
        cleanup()

        mocks.list.mockResolvedValue({ data: { recipients: [recipient] } })
        mocks.revoke.mockRejectedValue(offline)
        mocks.add.mockRejectedValue(offline)
        renderDialog()
        fireEvent.click(await screen.findByRole("button", { name: "Revoke" }))
        await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(2))

        addRecipients("bob@example.com")
        await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(3))
        expect(mocks.toast.error.mock.calls).toEqual([[CONNECTION_ERROR], [CONNECTION_ERROR], [CONNECTION_ERROR]])
        // Still filled in, so the owner can try again.
        expect(screen.getByDisplayValue("bob@example.com")).toBeTruthy()
    })
})

describe("RecipientsDialog share emails", () => {
    it("names the recipients whose email was not sent", async () => {
        mocks.add.mockResolvedValue({
            recipients: [created("alice@example.com", true), created("bob@example.com", false)],
        })
        renderDialog()

        addRecipients("alice@example.com, bob@example.com")

        expect(await screen.findByText(/No email was sent to bob@example\.com\./)).toBeTruthy()
        expect(mocks.toast.warning).toHaveBeenCalledWith("Added 2 recipients, but 1 email couldn't be sent")
        expect(mocks.toast.success).not.toHaveBeenCalled()
    })

    it("reports plain success when every email was sent", async () => {
        mocks.add.mockResolvedValue({ recipients: [created("alice@example.com", true)] })
        renderDialog()

        addRecipients("alice@example.com")

        await waitFor(() => expect(mocks.toast.success).toHaveBeenCalledWith("Added 1 recipient"))
        expect(screen.queryByText(/No email was sent/)).toBeNull()
    })
})
