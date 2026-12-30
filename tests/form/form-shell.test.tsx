import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { FormShell } from "@/components/form/public/form-shell"

afterEach(cleanup)

describe("FormShell", () => {
    it("opens every branding link in a new tab, so an embedded form keeps its answers", () => {
        render(<FormShell showBranding>questions</FormShell>)

        const links = screen.getAllByRole("link")
        expect(links).toHaveLength(3)
        for (const link of links) {
            expect(link.getAttribute("target")).toBe("_blank")
            expect(link.getAttribute("rel")).toBe("noopener noreferrer")
        }
    })
})
