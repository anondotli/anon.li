import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ReportStatusForm } from "@/app/(marketing)/report/report-status-form"

const TOKEN = "0123456789abcdef0123456789abcdef"
const fetchMock = vi.fn()

function respond(status: number, body: unknown) {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }))
}

function check(token: string) {
    fireEvent.change(screen.getByLabelText("Tracking token"), { target: { value: token } })
    fireEvent.click(screen.getByRole("button", { name: "Check status" }))
}

describe("ReportStatusForm", () => {
    beforeEach(() => {
        fetchMock.mockReset()
        vi.stubGlobal("fetch", fetchMock)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it.each([
        ["pending", "Waiting for review"],
        ["reviewed", "In review"],
        ["resolved", "Resolved"],
        ["dismissed", "Closed"],
    ])("shows a %s report as '%s' with its filing date", async (status, label) => {
        respond(200, { status, createdAt: "2026-12-11T12:00:00.000Z" })
        render(<ReportStatusForm />)
        check(TOKEN)

        expect(await screen.findByText(label)).toBeTruthy()
        expect(screen.getByText("Filed on December 11, 2026")).toBeTruthy()
        expect(screen.queryByRole("alert")).toBeNull()
    })

    it("sends the token in the request and keeps it out of the page URL", async () => {
        respond(200, { status: "pending", createdAt: "2026-12-11T12:00:00.000Z" })
        const pageUrl = window.location.href
        render(<ReportStatusForm />)
        check(`  ${TOKEN.toUpperCase()}\n`)

        await screen.findByText("Waiting for review")
        expect(fetchMock).toHaveBeenCalledExactlyOnceWith(`/api/abuse/status?token=${TOKEN}`, { cache: "no-store" })
        expect(window.location.href).toBe(pageUrl)
        // A named field would put the token in the URL if the browser submitted
        // the form itself, before the page is interactive.
        expect(screen.getByLabelText("Tracking token").hasAttribute("name")).toBe(false)
    })

    it("rejects something that is not a token without asking the server", async () => {
        render(<ReportStatusForm />)
        check("my report from last week")

        expect((await screen.findByRole("alert")).textContent).toContain("isn't a tracking token")
        expect(fetchMock).not.toHaveBeenCalled()
        expect(screen.getByLabelText("Tracking token").getAttribute("aria-invalid")).toBe("true")
    })

    it.each([
        [400, "isn't a tracking token"],
        [404, "can't find a report"],
        [429, "Too many checks"],
        [500, "try again later"],
    ])("explains a %i answer", async (status, text) => {
        respond(status, { error: "x" })
        render(<ReportStatusForm />)
        check(TOKEN)

        expect((await screen.findByRole("alert")).textContent).toContain(text)
    })

    it("clears an old result and lets the visitor retry after a network error", async () => {
        respond(200, { status: "resolved", createdAt: "2026-12-11T12:00:00.000Z" })
        fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        render(<ReportStatusForm />)
        check(TOKEN)
        await screen.findByText("Resolved")

        fireEvent.click(screen.getByRole("button", { name: "Check status" }))
        expect((await screen.findByRole("alert")).textContent).toContain("Check your connection")
        expect(screen.queryByText("Resolved")).toBeNull()
        await waitFor(() =>
            expect(screen.getByRole<HTMLButtonElement>("button", { name: "Check status" }).disabled).toBe(false),
        )
    })
})
