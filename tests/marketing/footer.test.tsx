import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ usePathname: () => "/alias" }))
vi.mock("@/components/shared/mode-toggle", () => ({ ModeToggle: () => null }))

import { SiteFooter } from "@/components/layout/footer"

describe("SiteFooter", () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it("shows the current year", () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date("2031-06-01T00:00:00Z"))
        render(<SiteFooter />)

        expect(screen.getByText(/© 2031 anon\.li/)).toBeTruthy()
    })

    it("announces the product switcher's state and closes it on Escape", () => {
        render(<SiteFooter />)
        const trigger = screen.getByRole("button", { name: /^anon\.li ?Alias$/ })
        expect(trigger.getAttribute("aria-expanded")).toBe("false")

        fireEvent.click(trigger)
        expect(trigger.getAttribute("aria-expanded")).toBe("true")
        screen.getByRole("link", { name: /^anon\.li Drop/ }).focus()

        fireEvent.keyDown(document.activeElement!, { key: "Escape" })
        expect(trigger.getAttribute("aria-expanded")).toBe("false")
        expect(document.activeElement).toBe(trigger)
    })
})
