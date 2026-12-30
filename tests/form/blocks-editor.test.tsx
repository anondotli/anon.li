import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { FormSchemaDoc } from "@/lib/form/schema"

afterEach(() => {
    cleanup()
    vi.clearAllMocks()
})

describe("FormBlocksEditor", () => {
    it("reorders questions with accessible move controls", async () => {
        const { FormBlocksEditor } = await import("@/components/form/dashboard/blocks-editor")
        const schema: FormSchemaDoc = {
            version: 1,
            title: "Test form",
            notifyOnSubmission: true,
            displayMode: "classic",
            submitButtonText: "Submit",
            fields: [
                { id: "first", type: "short_text", label: "First", required: false },
                { id: "second", type: "short_text", label: "Second", required: false },
            ],
        }
        const onChange = vi.fn()

        render(<FormBlocksEditor schema={schema} onChange={onChange} />)

        fireEvent.click(screen.getByRole("button", { name: "Expand First" }))
        fireEvent.click(screen.getByLabelText("Move First down"))

        expect(onChange).toHaveBeenCalledWith(
            expect.objectContaining({
                fields: [expect.objectContaining({ id: "second" }), expect.objectContaining({ id: "first" })],
            }),
        )
    })

    it("writes max file size in bytes from the MB editor", async () => {
        const { FormBlocksEditor } = await import("@/components/form/dashboard/blocks-editor")
        const schema: FormSchemaDoc = {
            version: 1,
            title: "Test form",
            notifyOnSubmission: true,
            displayMode: "classic",
            submitButtonText: "Submit",
            fields: [{ id: "files", type: "file", label: "Files", required: false, maxFiles: 1 }],
        }
        const onChange = vi.fn()

        render(<FormBlocksEditor schema={schema} onChange={onChange} maxFileSizeLimit={10 * 1024 * 1024} />)

        fireEvent.click(screen.getByRole("button", { name: "Expand Files" }))
        fireEvent.change(screen.getByLabelText("Max size (MB)"), { target: { value: "2" } })

        expect(onChange).toHaveBeenCalledWith(
            expect.objectContaining({
                fields: [
                    expect.objectContaining({
                        id: "files",
                        maxFileSize: 2 * 1024 * 1024,
                    }),
                ],
            }),
        )
    })

    it("defaults new file questions to the provided max file size limit", async () => {
        const { FormBlocksEditor } = await import("@/components/form/dashboard/blocks-editor")
        const schema: FormSchemaDoc = {
            version: 1,
            title: "Test form",
            notifyOnSubmission: true,
            displayMode: "classic",
            submitButtonText: "Submit",
            fields: [],
        }
        const onChange = vi.fn()

        render(<FormBlocksEditor schema={schema} onChange={onChange} maxFileSizeLimit={10 * 1024 * 1024} />)

        fireEvent.click(screen.getByRole("button", { name: "File upload" }))

        expect(onChange).toHaveBeenCalledWith(
            expect.objectContaining({
                fields: [
                    expect.objectContaining({
                        type: "file",
                        maxFileSize: 10 * 1024 * 1024,
                    }),
                ],
            }),
        )
    })

    it("keeps the question expanded while editing its field id", async () => {
        const { FormBlocksEditor } = await import("@/components/form/dashboard/blocks-editor")
        const initial: FormSchemaDoc = {
            version: 1,
            title: "Test form",
            notifyOnSubmission: true,
            displayMode: "classic",
            submitButtonText: "Submit",
            fields: [{ id: "name", type: "short_text", label: "Name", required: false }],
        }

        // Controlled harness: feeds updated schemas back, like builder-page.
        function Harness() {
            const [schema, setSchema] = useState(initial)
            return <FormBlocksEditor schema={schema} onChange={setSchema} />
        }
        render(<Harness />)

        fireEvent.click(screen.getByRole("button", { name: "Expand Name" }))
        const idInput = screen.getByLabelText("Field ID")
        idInput.focus()
        fireEvent.change(idInput, { target: { value: "n" } })

        // The editor must stay open (Field ID still rendered) and the input
        // must keep focus — a collapsing/remounting block fails both.
        const idInputAfter = screen.queryByLabelText("Field ID")
        expect(idInputAfter).not.toBeNull()
        expect(document.activeElement).toBe(idInputAfter)
    })

    it("keeps a question expanded when it is moved", async () => {
        const { FormBlocksEditor } = await import("@/components/form/dashboard/blocks-editor")
        const initial: FormSchemaDoc = {
            version: 1,
            title: "Test form",
            notifyOnSubmission: true,
            displayMode: "classic",
            submitButtonText: "Submit",
            fields: [
                { id: "first", type: "short_text", label: "First", required: false },
                { id: "second", type: "short_text", label: "Second", required: false },
            ],
        }

        function Harness() {
            const [schema, setSchema] = useState(initial)
            return <FormBlocksEditor schema={schema} onChange={setSchema} />
        }
        render(<Harness />)

        fireEvent.click(screen.getByRole("button", { name: "Expand First" }))
        fireEvent.click(screen.getByLabelText("Move First down"))

        // Expansion follows the moved field, not the position it left.
        expect(screen.getByRole("button", { name: "Collapse First" })).toBeTruthy()
        expect(screen.getByRole("button", { name: "Expand Second" })).toBeTruthy()
    })

    it("updates visibility rules when a referenced field id is renamed", async () => {
        const { FormBlocksEditor } = await import("@/components/form/dashboard/blocks-editor")
        const initial: FormSchemaDoc = {
            version: 1,
            title: "Test form",
            notifyOnSubmission: true,
            displayMode: "classic",
            submitButtonText: "Submit",
            fields: [
                { id: "email", type: "email", label: "Email", required: false },
                {
                    id: "details",
                    type: "long_text",
                    label: "Details",
                    required: false,
                    visibleWhen: { fieldId: "email", op: "isNotEmpty" },
                },
            ],
        }

        const changes: FormSchemaDoc[] = []
        function Harness() {
            const [schema, setSchema] = useState(initial)
            return (
                <FormBlocksEditor
                    schema={schema}
                    onChange={(next) => {
                        changes.push(next)
                        setSchema(next)
                    }}
                />
            )
        }
        render(<Harness />)

        fireEvent.click(screen.getByRole("button", { name: "Expand Email" }))
        fireEvent.change(screen.getByLabelText("Field ID"), { target: { value: "work_email" } })

        const last = changes[changes.length - 1]
        expect(last).toBeDefined()
        expect(last?.fields[0]).toMatchObject({ id: "work_email" })
        expect(last?.fields[1]).toMatchObject({
            visibleWhen: { fieldId: "work_email", op: "isNotEmpty" },
        })
    })
})

describe("question settings typed one key at a time", () => {
    async function renderEditor(fields: FormSchemaDoc["fields"]) {
        const { FormBlocksEditor } = await import("@/components/form/dashboard/blocks-editor")
        const current: { fields: FormSchemaDoc["fields"] } = { fields }
        function Harness() {
            const [schema, setSchema] = useState<FormSchemaDoc>({
                version: 1,
                title: "Test form",
                notifyOnSubmission: true,
                displayMode: "classic",
                submitButtonText: "Submit",
                fields,
            })
            current.fields = schema.fields
            return <FormBlocksEditor schema={schema} onChange={setSchema} />
        }
        render(<Harness />)
        return current
    }

    /** Appends each key to whatever the input holds by then, as a keyboard would. */
    function typeKeys(input: HTMLInputElement, keys: Iterable<string>) {
        for (const key of keys) fireEvent.input(input, { target: { value: input.value + key } })
    }

    const fileField = (id: string, label: string) =>
        ({ id, type: "file", label, required: false, maxFiles: 1 }) as const

    it("accepts more than one file type", async () => {
        const current = await renderEditor([fileField("files", "Files")])
        fireEvent.click(screen.getByRole("button", { name: "Expand Files" }))
        const input = screen.getByLabelText<HTMLInputElement>("Accepted types")

        typeKeys(input, "image/*, application/pdf")

        expect(input.value).toBe("image/*, application/pdf")
        expect(current.fields[0]).toMatchObject({ acceptedMimeTypes: ["image/*", "application/pdf"] })
    })

    it("shows each file question's own types after they swap places", async () => {
        await renderEditor([fileField("first", "First"), fileField("second", "Second")])
        fireEvent.click(screen.getByRole("button", { name: "Expand First" }))
        fireEvent.click(screen.getByRole("button", { name: "Expand Second" }))
        typeKeys(screen.getAllByLabelText<HTMLInputElement>("Accepted types")[0]!, "image/*")

        fireEvent.click(screen.getByLabelText("Move First down"))

        const inputs = screen.getAllByLabelText<HTMLInputElement>("Accepted types")
        expect(inputs.map((input) => input.value)).toEqual(["", "image/*"])
    })

    it("lets a number setting be cleared and retyped", async () => {
        const current = await renderEditor([fileField("files", "Files")])
        fireEvent.click(screen.getByRole("button", { name: "Expand Files" }))
        const input = screen.getByLabelText<HTMLInputElement>("Max files")

        fireEvent.focus(input)
        fireEvent.input(input, { target: { value: "" } })
        expect(input.value).toBe("")
        typeKeys(input, "5")

        expect(input.value).toBe("5")
        expect(current.fields[0]).toMatchObject({ maxFiles: 5 })
    })

    it("falls back to the default when a number setting is left empty", async () => {
        const current = await renderEditor([{ ...fileField("files", "Files"), maxFiles: 4 }])
        fireEvent.click(screen.getByRole("button", { name: "Expand Files" }))
        const input = screen.getByLabelText<HTMLInputElement>("Max files")

        fireEvent.focus(input)
        fireEvent.input(input, { target: { value: "" } })
        fireEvent.blur(input)

        expect(input.value).toBe("1")
        expect(current.fields[0]).toMatchObject({ maxFiles: 1 })
    })

    it("keeps the zeros of a decimal in a visibility rule", async () => {
        const current = await renderEditor([
            { id: "amount", type: "number", label: "Amount", required: false },
            {
                id: "details",
                type: "short_text",
                label: "Details",
                required: false,
                visibleWhen: { fieldId: "amount", op: "gt" },
            },
        ])
        fireEvent.click(screen.getByRole("button", { name: "Expand Details" }))
        const input = screen.getByLabelText<HTMLInputElement>("Value")

        // jsdom empties a number input holding "1.", so the point comes with the next digit.
        typeKeys(input, ["1", ".0", "5"])

        expect(input.value).toBe("1.05")
        expect(current.fields[1]).toMatchObject({ visibleWhen: { fieldId: "amount", op: "gt", value: 1.05 } })
    })
})
