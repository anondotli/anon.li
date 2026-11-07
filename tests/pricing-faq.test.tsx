import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { PricingFAQ } from "@/components/marketing/pricing/faq"

function questionButton(name: string) {
    return screen.getByRole("button", { name })
}

describe("PricingFAQ", () => {
    it("exposes open state to assistive technology", () => {
        render(<PricingFAQ />)
        const button = questionButton("Can I change plans at any time?")

        expect(button.getAttribute("aria-expanded")).toBe("false")
        fireEvent.click(button)
        expect(button.getAttribute("aria-expanded")).toBe("true")
        expect(document.getElementById(button.getAttribute("aria-controls")!)?.hasAttribute("inert")).toBe(false)
    })

    it("keeps the item the user opened open after search re-numbers the list", () => {
        render(<PricingFAQ />)
        fireEvent.change(screen.getByPlaceholderText("Search questions..."), { target: { value: "refund" } })

        const refunds = questionButton("Do you offer refunds?")
        fireEvent.click(refunds)
        expect(refunds.getAttribute("aria-expanded")).toBe("true")

        fireEvent.change(screen.getByPlaceholderText("Search questions..."), { target: { value: "" } })

        // The plans category lists other questions before it; index-based keys
        // used to open whichever question sat at the search-result position.
        expect(questionButton("Do you offer refunds?").getAttribute("aria-expanded")).toBe("true")
        expect(
            questionButton("What's the difference between Bundle, Alias, Drop, and Form?").getAttribute(
                "aria-expanded",
            ),
        ).toBe("false")
    })
})
