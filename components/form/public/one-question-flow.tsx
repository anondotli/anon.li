"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { useVisibleFormFields } from "@/components/form/use-visible-form-fields"
import { validateFormFieldAnswer } from "@/lib/form/answer-validation"
import { isEmptyAnswer, type FormField, type FormSchemaDoc } from "@/lib/form/schema"

import { getFieldBehavior, letterToIndex } from "./fields"
import { ProgressRail } from "./progress-rail"
import { QuestionFrame, type QuestionFrameHandle } from "./question-frame"

interface Props {
    schema: FormSchemaDoc
    answers: Record<string, unknown>
    onChange: (next: Record<string, unknown>) => void
    onSubmit: () => Promise<void> | void
    submitButtonText: string
    disabled?: boolean
    /** Render-prop slot below the question content (for Turnstile, errors, progress). */
    bottomSlot?: (ctx: { field: FormField; isLast: boolean }) => React.ReactNode
}

export function OneQuestionFlow({
    schema,
    answers,
    onChange,
    onSubmit,
    submitButtonText,
    disabled,
    bottomSlot,
}: Props) {
    const visibleFields = useVisibleFormFields(schema, answers, onChange)

    const [step, setStep] = useState(0)
    const [error, setError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)
    const interactedStepsRef = useRef<Set<string>>(new Set())
    const frameRef = useRef<QuestionFrameHandle>(null)

    const clampedStep = Math.min(step, Math.max(0, visibleFields.length - 1))
    const current = visibleFields[clampedStep]
    const isLast = clampedStep === visibleFields.length - 1

    const setAnswer = useCallback(
        (id: string, value: unknown) => {
            interactedStepsRef.current.add(id)
            setError(null)
            onChange({ ...answers, [id]: value })
        },
        [answers, onChange],
    )

    const goBack = useCallback(() => {
        setError(null)
        setStep((s) => Math.max(0, s - 1))
    }, [])

    const goForward = useCallback(async () => {
        if (!current) return
        const value = answers[current.id]
        const err = validateFormFieldAnswer(current, value)
        if (err) {
            setError(err)
            frameRef.current?.shake()
            frameRef.current?.focus()
            return
        }
        setError(null)
        if (isLast) {
            try {
                setSubmitting(true)
                await onSubmit()
            } finally {
                setSubmitting(false)
            }
        } else {
            setStep((s) => s + 1)
        }
    }, [current, answers, isLast, onSubmit])

    // Auto-advance: only when the user has interacted with this step in this session.
    // Never on the last question — advancing there would submit the form on a
    // single click; the respondent confirms with the Submit button instead.
    const wasAutoAdvanced = useRef<Set<string>>(new Set())
    useEffect(() => {
        if (!current || isLast) return
        const behavior = getFieldBehavior(current)
        if (!behavior.autoAdvances) return
        if (wasAutoAdvanced.current.has(current.id)) return
        if (!interactedStepsRef.current.has(current.id)) return
        const value = answers[current.id]
        if (isEmptyAnswer(value)) return
        wasAutoAdvanced.current.add(current.id)
        const id = window.setTimeout(() => {
            void goForward()
        }, 220)
        return () => window.clearTimeout(id)
    }, [current, isLast, answers, goForward])

    // Global keyboard handler.
    useEffect(() => {
        if (!current || disabled) return
        const behavior = getFieldBehavior(current)

        const onKey = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null
            const isInInput = Boolean(
                target?.closest("button, input, textarea, select, a[href], [contenteditable='true']"),
            )

            if (e.key === "Escape") {
                // Let open dropdowns/popovers and text inputs consume Escape
                // (e.g. closing a select) without also leaving the question.
                if (
                    e.defaultPrevented ||
                    target?.closest(
                        "input, textarea, select, [contenteditable='true'], [role='listbox'], [role='combobox'], [role='menu'], [role='dialog'], [data-radix-popper-content-wrapper]",
                    )
                ) {
                    return
                }
                e.preventDefault()
                goBack()
                return
            }

            if (e.key === "Enter" && !e.shiftKey && !isInInput) {
                if (behavior.enterAdvances) {
                    e.preventDefault()
                    void goForward()
                }
                return
            }

            // Letter keys → select option (single/multi). Skip when typing in a real input.
            if (
                behavior.acceptsLetterKeys &&
                !isInInput &&
                /^[a-zA-Z]$/.test(e.key) &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.altKey
            ) {
                const idx = letterToIndex(e.key)
                if (idx === null) return
                if (current.type === "single_select") {
                    const option = current.options[idx]
                    if (option !== undefined) {
                        e.preventDefault()
                        setAnswer(current.id, option)
                    }
                } else if (current.type === "multi_select") {
                    const option = current.options[idx]
                    if (option !== undefined) {
                        e.preventDefault()
                        const selected = Array.isArray(answers[current.id]) ? (answers[current.id] as string[]) : []
                        const next = selected.includes(option)
                            ? selected.filter((o) => o !== option)
                            : [...selected, option]
                        setAnswer(current.id, next)
                    }
                }
                return
            }

            // Number keys → rating / linear-scale shortcut. Skip when typing in a real input.
            if (behavior.acceptsNumberKeys && !isInInput && /^[0-9]$/.test(e.key)) {
                const n = Number(e.key)
                if (current.type === "rating") {
                    if (n >= 1 && n <= current.max) {
                        e.preventDefault()
                        setAnswer(current.id, n)
                    }
                } else if (current.type === "linear_scale") {
                    if (n >= current.min && n <= current.max) {
                        e.preventDefault()
                        setAnswer(current.id, n)
                    }
                }
            }
        }

        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [current, disabled, answers, goBack, goForward, setAnswer])

    if (visibleFields.length === 0) {
        return (
            <div className="flex min-h-svh flex-col items-center justify-center px-6 py-16 text-center">
                <p className="font-serif text-2xl text-muted-foreground">This form has no questions yet.</p>
            </div>
        )
    }

    if (!current) {
        return (
            <div className="flex min-h-svh flex-col items-center justify-center px-6 py-16 text-center">
                <p className="font-serif text-2xl text-muted-foreground">
                    No visible questions for the current answers.
                </p>
            </div>
        )
    }

    return (
        <>
            <div className="flex min-h-svh flex-col justify-center pt-24 pb-24 sm:pt-28">
                <div className="mx-auto w-full max-w-3xl">
                    <div key={current.id} className="duration-500 animate-in fade-in slide-in-from-bottom-6">
                        <QuestionFrame
                            ref={frameRef}
                            field={current}
                            value={answers[current.id]}
                            onChange={(v) => setAnswer(current.id, v)}
                            onAdvance={() => void goForward()}
                            disabled={disabled || submitting}
                            error={error}
                            index={clampedStep + 1}
                            total={visibleFields.length}
                            isLast={isLast}
                            submitLabel={isLast ? submitButtonText : undefined}
                        />
                        {bottomSlot ? <div className="mt-10">{bottomSlot({ field: current, isLast })}</div> : null}
                    </div>
                </div>
            </div>

            <ProgressRail
                index={clampedStep + 1}
                total={visibleFields.length}
                canBack={clampedStep > 0}
                canForward={!current.required || !isEmptyAnswer(answers[current.id])}
                onBack={goBack}
                onForward={() => void goForward()}
                disabled={disabled || submitting}
            />
        </>
    )
}
