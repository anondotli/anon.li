import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import ComparisonPage from "@/app/(marketing)/compare/[slug]/page"
import DropProductPage from "@/app/(marketing)/drop/page"
import { FeatureItem } from "@/components/marketing/feature-item"

describe("features that are missing are announced, not only drawn", () => {
    it("marks a plan feature that is not included", () => {
        render(
            <ul>
                <FeatureItem included text="Custom domains" />
                <FeatureItem included={false} text="Custom domains" />
            </ul>,
        )

        const items = screen.getAllByRole("listitem").map((item) => item.textContent)
        expect(items).toEqual(["Custom domains", "Not included: Custom domains"])
    })

    it("gives the yes and no cells of a comparison page a text", async () => {
        render(await ComparisonPage({ params: Promise.resolve({ slug: "dropbox" }) }))

        const row = screen.getByRole("row", { name: /Real-time document collaboration/ })
        const [, anonli, dropbox] = within(row).getAllByRole("cell")
        expect(anonli!.textContent).toBe("No")
        expect(dropbox!.textContent).toBe("Yes")
    })

    it("describes Dropbox's free plan and missing download limit in the Drop table", () => {
        render(<DropProductPage />)

        const cells = (feature: string) => {
            const texts: (string | null)[] = []
            let cell = screen.getByText(feature).nextElementSibling
            for (let i = 0; i < 3; i++) {
                texts.push(cell!.querySelector(".sr-only")!.textContent)
                cell = cell!.nextElementSibling
            }
            return texts
        }
        // Columns: anon.li, WeTransfer, Dropbox
        expect(cells("Free Account")).toEqual(["Yes", "Yes", "Yes"])
        expect(cells("Download Limits")).toEqual(["Yes", "No", "No"])
        expect(screen.getByRole("link", { name: "anon.li vs Dropbox" }).getAttribute("href")).toBe("/compare/dropbox")
    })
})
