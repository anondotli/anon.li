/** A file is checked by the type its upload will declare, which is what the server checks. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { FileField } from "@/components/form/public/fields/file-field"

afterEach(cleanup)

function attach(file: File, acceptedMimeTypes?: string[]) {
    const onChange = vi.fn()
    const { container } = render(
        <FileField
            field={{ id: "files", type: "file", label: "Files", required: false, maxFiles: 1, acceptedMimeTypes }}
            value={undefined}
            onChange={onChange}
            presentation="compact"
        />,
    )
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [file] } })
    return onChange
}

describe("FileField accepted types", () => {
    const page = () => new File(["<p>hi</p>"], "page.html", { type: "text/html" })

    it("refuses an .html file at selection when the question accepts only text", () => {
        const onChange = attach(page(), ["text/*"])

        expect(onChange).not.toHaveBeenCalled()
        expect(screen.getByRole("alert").textContent).toBe(
            "One or more files use a type this question does not accept.",
        )
    })

    it("takes an .html file when the question accepts any type", () => {
        const file = page()
        expect(attach(file)).toHaveBeenCalledWith([file])
        expect(screen.queryByRole("alert")).toBeNull()
    })

    it("takes a file of an accepted type", () => {
        const file = new File(["x"], "notes.txt", { type: "text/plain" })
        expect(attach(file, ["text/*"])).toHaveBeenCalledWith([file])
    })
})
