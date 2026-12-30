import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import NotFound from "@/app/not-found"
import { SkipLink } from "@/components/shared/skip-link"

afterEach(() => window.history.replaceState(null, "", "/"))

describe("SkipLink", () => {
    it("moves focus to the main area without replacing a Drop key in the address", () => {
        window.history.replaceState(null, "", "/d/abc#the-drop-key")
        render(
            <>
                <SkipLink />
                <main id="main-content">Content</main>
            </>,
        )

        const followed = fireEvent.click(screen.getByRole("link", { name: "Skip to content" }))

        expect(followed).toBe(false)
        expect(document.activeElement).toBe(screen.getByRole("main"))
        expect(window.location.hash).toBe("#the-drop-key")
    })

    it("reaches the text of the 404 page", () => {
        render(
            <>
                <SkipLink />
                <NotFound />
            </>,
        )

        fireEvent.click(screen.getByRole("link", { name: "Skip to content" }))

        expect(document.activeElement).toBe(screen.getByRole("main"))
        expect(document.activeElement?.textContent).toContain("Page not found")
    })

    it("stays an ordinary link on a page without that area", () => {
        render(<SkipLink />)
        expect(fireEvent.click(screen.getByRole("link", { name: "Skip to content" }))).toBe(true)
    })
})
