/**
 * Typing a number one key at a time keeps the digits the respondent typed, in
 * the field and in the stored answer.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, describe, expect, it } from "vitest"

import { ClassicFlow } from "@/components/form/public/classic-flow"
import { QuestionFrame } from "@/components/form/public/question-frame"
import { FormSchemaDoc, validateAnswersAgainstSchema } from "@/lib/form/schema"

afterEach(cleanup)

const schema = FormSchemaDoc.parse({
    version: 1,
    title: "Test form",
    fields: [{ id: "amount", type: "number", label: "Amount", required: true }],
})

/**
 * Appends each key to whatever the input holds by then. jsdom empties a number
 * input holding "1.", so the point arrives together with the digit after it.
 */
function typeKeys(input: HTMLInputElement, keys: string[]) {
    for (const key of keys) fireEvent.input(input, { target: { value: input.value + key } })
}

const CASES: { text: string; keys: string[] }[] = [
    { text: "1.05", keys: ["1", ".0", "5"] },
    { text: "0.05", keys: ["0", ".0", "5"] },
    { text: "1.505", keys: ["1", ".5", "0", "5"] },
    { text: "-0.05", keys: ["-0", ".0", "5"] },
    { text: "100", keys: ["1", "0", "0"] },
]

describe("number question", () => {
    it.each(CASES)("records $text on a classic form", ({ text, keys }) => {
        let stored: Record<string, unknown> = {}
        function Harness() {
            const [answers, setAnswers] = useState<Record<string, unknown>>({})
            stored = answers
            return <ClassicFlow schema={schema} answers={answers} onChange={setAnswers} title="Form" footer={null} />
        }
        render(<Harness />)
        const input = screen.getByLabelText<HTMLInputElement>(/Amount/)

        typeKeys(input, keys)

        expect(input.value).toBe(text)
        expect(validateAnswersAgainstSchema(schema, stored)).toEqual({ amount: Number(text) })
    })

    it("records 1.05 when questions are shown one at a time, and can be cleared", () => {
        let stored: unknown
        function Harness() {
            const [value, setValue] = useState<unknown>(undefined)
            stored = value
            return (
                <QuestionFrame
                    field={schema.fields[0]!}
                    value={value}
                    onChange={setValue}
                    onAdvance={() => {}}
                    index={1}
                    total={1}
                />
            )
        }
        render(<Harness />)
        const input = screen.getByLabelText<HTMLInputElement>(/Amount/)

        typeKeys(input, ["1", ".0", "5"])
        expect(input.value).toBe("1.05")
        expect(stored).toBe(1.05)

        fireEvent.input(input, { target: { value: "" } })
        expect(input.value).toBe("")
        expect(stored).toBe("")
    })
})
