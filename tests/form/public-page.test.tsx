/**
 * The public form page and its metadata share one form lookup per request.
 */
import { describe, expect, it, vi } from "vitest"

const { getPublicForm } = vi.hoisted(() => ({ getPublicForm: vi.fn() }))

// Outside a server render React's cache() does not memoize, so stand in for one request.
vi.mock("react", async (importOriginal) => ({
    ...(await importOriginal<typeof import("react")>()),
    cache: <T,>(load: (key: string) => T) => {
        const results = new Map<string, T>()
        return (key: string) => {
            if (!results.has(key)) results.set(key, load(key))
            return results.get(key)
        }
    },
}))
vi.mock("@/lib/services/form/service", () => ({ FormService: { getPublicForm } }))
vi.mock("@/components/form/public/submission-page", () => ({ FormSubmissionPage: () => null }))

import FormPage, { generateMetadata } from "@/app/(public)/f/[id]/page"

describe("public form page", () => {
    it("loads the form once for the page and its metadata", async () => {
        getPublicForm.mockResolvedValue({ title: "Intake", description: null })
        const params = Promise.resolve({ id: "a1b2c3d4" })

        const metadata = await generateMetadata({ params })
        const page = await FormPage({ params })

        expect(metadata.title).toEqual({ absolute: "Intake | anon.li Form" })
        expect(page.props).toEqual({ form: { title: "Intake", description: null } })
        expect(getPublicForm).toHaveBeenCalledTimes(1)
    })
})
