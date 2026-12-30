import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { metadata as businessMetadata } from "@/app/(marketing)/business/page"
import { metadata as compareMetadata } from "@/app/(marketing)/compare/page"
import McpPage from "@/app/(marketing)/mcp/page"
import SecurityPage from "@/app/(marketing)/security/page"
import { metadata as subProcessorsMetadata } from "@/app/(marketing)/sub-processors/page"
import sitemap from "@/app/sitemap"
import { getFeatureById } from "@/config/features"
import { getFile } from "@/lib/content/mdx"

describe("page titles", () => {
    it.each([
        ["/sub-processors", subProcessorsMetadata],
        ["/business", businessMetadata],
        ["/compare", compareMetadata],
    ])("leaves the brand of %s to the layout's title template", (_path, metadata) => {
        expect(metadata.title).toEqual(expect.any(String))
        expect(metadata.title).not.toContain("anon.li")
    })
})

describe("/security", () => {
    it("puts the linked two-factor anchor on the two-factor card", () => {
        render(<SecurityPage />)

        const anchor = getFeatureById("trust_two_factor")!.href.split("#")[1]!
        const target = document.getElementById(anchor)
        expect(target?.textContent).toContain("Two-Factor Authentication")
        expect(target?.textContent).not.toContain("Drop Encryption")
    })
})

describe("/mcp", () => {
    it("lists the form tools", () => {
        render(<McpPage />)

        for (const tool of ["list_forms", "toggle_form", "delete_form"]) {
            expect(screen.getByText(tool)).toBeTruthy()
        }
    })
})

describe("sitemap dates", () => {
    it("reports a date only for pages that have a real one", async () => {
        const entries = await sitemap()
        const dateOf = (path: string) => entries.find((entry) => entry.url === `https://anon.li${path}`)!.lastModified

        expect(dateOf("/pricing")).toBeUndefined()
        expect(dateOf("/docs/api/alias")).toBeUndefined()
        for (const page of ["privacy", "terms"]) {
            const { lastUpdated } = (await getFile("docs", `legal/${page}`))!.metadata
            expect(dateOf(`/${page}`)).toBe(new Date(lastUpdated as string).toISOString())
        }
        expect(dateOf("/compare/dropbox")).toEqual(expect.any(String))
        expect(dateOf("/blog/introduction")).toEqual(expect.any(String))
    })
})
