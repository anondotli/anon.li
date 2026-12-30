import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { MDXContent } from "@/components/shared/mdx-content"
import { getFile, getFiles } from "@/lib/content/mdx"

/** Renders MDX the way the docs pages do; MDXRemote is an async server component. */
async function renderMdx(source: string) {
    const element = MDXContent({ source })
    return render(await element.type(element.props))
}

describe("Step", () => {
    it("shows its number", async () => {
        const { container } = await renderMdx('<Step step="2" title="Create an alias">\n\nRun it.\n\n</Step>')

        expect(container.textContent).toBe("2Create an aliasRun it.")
    })

    it("has a number that survives the MDX compiler in every docs page", async () => {
        for (const file of await getFiles("docs")) {
            const source = (await getFile("docs", file.replace(/\.mdx$/, "")))?.content ?? ""
            for (const [tag] of source.matchAll(/<Step\b[^>]*>/g)) {
                expect(tag, file).toMatch(/ step="\d+"/)
            }
        }
    })
})
