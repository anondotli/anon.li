import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const push = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

import { AdminCommandPalette } from "@/components/admin/command-palette"

beforeAll(() => {
    // cmdk uses both; jsdom has neither.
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

beforeEach(() => push.mockClear())

describe("AdminCommandPalette", () => {
    it.each([
        ["billing", "/admin/billing"],
        ["audit", "/admin/audit"],
        ["api", "/admin/api-keys"],
        ["keys api ", "/admin/api-keys"],
        ["stripe", "/admin/billing"],
    ])("opens the page that matches %j on Enter", async (query, href) => {
        render(<AdminCommandPalette />)
        fireEvent.keyDown(document, { key: "k", ctrlKey: true })
        const input = screen.getByRole("combobox")
        await act(async () => fireEvent.change(input, { target: { value: query } }))

        expect(screen.getAllByRole("option")).toHaveLength(1)
        fireEvent.keyDown(input, { key: "Enter" })

        expect(push).toHaveBeenCalledExactlyOnceWith(href)
    })
})
