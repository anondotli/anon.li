import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ApiUsageCard } from "@/components/dashboard/api-usage-card"

const quota = (used: number) => ({
    used,
    limit: 500,
    remaining: 500 - used,
    resetAt: "2027-01-01T00:00:00.000Z",
    unlimited: false,
})
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const fetchMock = vi.fn()

beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

describe("ApiUsageCard", () => {
    it("shows the personal quota of all three APIs", async () => {
        fetchMock.mockResolvedValue(respond({ alias: quota(10), drop: quota(20), form: quota(30) }))
        render(<ApiUsageCard />)

        expect(await screen.findByText("Form API")).toBeTruthy()
        expect(screen.getByText("30 / 500")).toBeTruthy()
        expect(fetchMock).toHaveBeenCalledWith("/api/user/usage", expect.any(Object))
    })

    it("requests the active team's quota and does not tell its members to upgrade", async () => {
        fetchMock.mockResolvedValue(respond({ alias: quota(500), drop: quota(0), form: quota(0) }))
        render(<ApiUsageCard scope="active" />)

        expect(await screen.findByText("Your team has used all of its API requests for this month.")).toBeTruthy()
        expect(screen.queryByText(/upgrade/i)).toBeNull()
        expect(fetchMock).toHaveBeenCalledWith("/api/user/usage?scope=active", expect.any(Object))
    })

    it("shows why the team's quota is refused", async () => {
        fetchMock.mockResolvedValue(respond({ error: "Your team requires two-factor authentication" }, 403))
        render(<ApiUsageCard scope="active" />)

        expect((await screen.findByRole("alert")).textContent).toBe("Your team requires two-factor authentication")
    })

    it("spans both columns when wide", async () => {
        fetchMock.mockResolvedValue(respond({ alias: quota(0), drop: quota(0), form: quota(0) }))
        const { container } = render(<ApiUsageCard wide />)
        await screen.findByText("Form API")

        const card = container.firstElementChild!
        expect(card.classList.contains("md:col-span-2")).toBe(true)
        expect(card.classList.contains("shadow-sm")).toBe(true)
    })
})
