import { fireEvent, render, screen } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"

import FAQPage from "@/app/(marketing)/faq/page"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { renderMarkdownDocument } from "@/lib/content/markdown-render"

const accordion = (
    <Accordion type="single" collapsible>
        <AccordionItem value="one">
            <AccordionTrigger>Can you see my files?</AccordionTrigger>
            <AccordionContent>
                No, <a href="/security">see why</a>.
            </AccordionContent>
        </AccordionItem>
    </Accordion>
)

describe("Accordion", () => {
    it("serves the closed answer once, hidden from the page and from the keyboard", () => {
        const html = renderToString(accordion)

        expect(html.match(/see why/g)).toHaveLength(1)
        const page = document.createElement("div")
        page.innerHTML = html
        const panel = page.querySelector("[role=region]")!
        expect(panel.getAttribute("data-state")).toBe("closed")
        expect(panel.className).toContain("data-[state=closed]:invisible")
        // The child sets its own visibility so that it can fade out after the panel closed.
        expect(panel.firstElementChild!.classList.contains("invisible")).toBe(true)
    })

    it("opens and closes from its trigger", () => {
        render(accordion)
        const trigger = screen.getByRole("button", { name: "Can you see my files?" })
        const panel = screen.getByRole("region")

        expect(trigger.getAttribute("aria-expanded")).toBe("false")
        fireEvent.click(trigger)
        expect(trigger.getAttribute("aria-expanded")).toBe("true")
        expect(trigger.getAttribute("aria-controls")).toBe(panel.id)
        expect(panel.getAttribute("data-state")).toBe("open")
        fireEvent.click(trigger)
        expect(panel.getAttribute("data-state")).toBe("closed")
    })

    it("gives the markdown version of /faq its answers", () => {
        const html = `<main>${renderToString(<FAQPage />)}</main>`
        const { markdown } = renderMarkdownDocument(html, "https://anon.li/faq")

        expect(markdown).toMatch(/### What does 'zero knowledge' mean\?\s+For anon\.li, zero knowledge applies to Drop/)
    })
})
