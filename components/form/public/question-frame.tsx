"use client"

import { ArrowRight, AlertCircle } from "lucide-react"
import { forwardRef, useImperativeHandle, useRef } from "react"

import { Button } from "@/components/ui/button"
import type { FormField } from "@/lib/form/schema"

import { FieldInput, type FieldHandle, getFieldBehavior } from "./fields"
import { PressEnterHint, KeyboardHint, Kbd } from "./keyboard-hint"

export interface QuestionFrameHandle {
    focus: () => void
    shake: () => void
}

interface Props {
    field: FormField
    value: unknown
    onChange: (next: unknown) => void
    onAdvance: () => void
    disabled?: boolean
    error?: string | null
    /** 1-based position of this question among all visible. */
    index: number
    /** Total number of visible questions. */
    total: number
    /** Override label of the OK / submit button. */
    submitLabel?: string
    /** When true, this is the final question and the button should say submit. */
    isLast?: boolean
}

export const QuestionFrame = forwardRef<QuestionFrameHandle, Props>(function QuestionFrame(
    { field, value, onChange, onAdvance, disabled, error, index, total, submitLabel, isLast },
    ref,
) {
    const fieldRef = useRef<FieldHandle>(null)
    const wrapperRef = useRef<HTMLDivElement>(null)

    useImperativeHandle(
        ref,
        () => ({
            focus: () => fieldRef.current?.focus(),
            shake: () => {
                const el = wrapperRef.current
                if (!el) return
                el.classList.remove("animate-shake")
                // Force reflow so the animation re-triggers when called twice in a row.
                void el.offsetWidth
                el.classList.add("animate-shake")
            },
        }),
        [],
    )

    const behavior = getFieldBehavior(field)
    // Optional auto-advance questions still need an explicit way to skip them,
    // and the last question never auto-advances, so it always shows Submit.
    const showOk = !behavior.autoAdvances || !field.required || isLast
    const padded = String(index).padStart(String(total).length, "0")
    const helpId = field.helpText ? `${field.id}-help` : null
    const errorId = error ? `${field.id}-error` : null
    const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined

    return (
        <div ref={wrapperRef} className="w-full max-w-2xl">
            <div className="mb-4 flex items-center gap-2 font-mono text-xs text-muted-foreground">
                <span>{padded}</span>
                <ArrowRight className="h-3 w-3" />
            </div>

            <label
                htmlFor={field.id}
                className="block font-serif text-3xl leading-[1.1] font-medium tracking-tight sm:text-4xl md:text-5xl"
            >
                {field.label}
                {field.required ? <span className="ml-1.5 text-destructive">*</span> : null}
            </label>

            {field.helpText ? (
                <p id={helpId ?? undefined} className="mt-3 max-w-xl text-base leading-relaxed text-muted-foreground">
                    {field.helpText}
                </p>
            ) : null}

            <div className="mt-8">
                <FieldInput
                    ref={fieldRef}
                    field={field}
                    value={value}
                    onChange={onChange}
                    // Picking a choice on the last question must not submit the
                    // form by itself; the respondent confirms with Submit.
                    onAdvance={isLast && behavior.autoAdvances ? undefined : onAdvance}
                    presentation="spotlight"
                    disabled={disabled}
                    autoFocus
                    invalid={Boolean(error)}
                    describedBy={describedBy}
                />
            </div>

            {error ? (
                <div
                    id={`${field.id}-error`}
                    role="alert"
                    className="mt-4 flex items-center gap-2 text-sm text-destructive"
                >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            ) : null}

            {showOk ? (
                <div className="mt-8 flex flex-wrap items-center gap-4">
                    <Button
                        type="button"
                        size="lg"
                        onClick={onAdvance}
                        disabled={disabled}
                        className="h-12 min-w-[7rem] px-6 text-base"
                    >
                        {submitLabel ?? (isLast ? "Submit" : "OK")}
                        <ArrowRight className="ml-2 h-4 w-4" />
                    </Button>
                    {field.type === "long_text" ? (
                        <KeyboardHint>
                            <Kbd>↵</Kbd> for new line · <Kbd>⌘/Ctrl</Kbd> + <Kbd>↵</Kbd> to continue
                        </KeyboardHint>
                    ) : (
                        <PressEnterHint label="to continue" />
                    )}
                </div>
            ) : null}
        </div>
    )
})
