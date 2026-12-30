"use client"

import { Loader2, AlertCircle, Eye, EyeOff, Lock, Shield } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"
import { ZodError } from "zod"

import { SlowKeyNotice } from "@/components/shared/slow-key-notice"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Turnstile } from "@/components/ui/turnstile"
import { readApiData } from "@/lib/api/client"
import { encryptForForm } from "@/lib/crypto/asymmetric"
import { cryptoService } from "@/lib/crypto/service.client"
import { safeUploadMimeType } from "@/lib/drop/mime"
import { collectFormFieldErrors } from "@/lib/form/answer-validation"
import { isFile, mimeAllowed } from "@/lib/form/file-types"
import {
    revokeFormAttachmentUpload,
    uploadFormAttachments,
    type FormAttachmentProgress,
    type SelectedFormFile,
    type UploadedFormFile,
} from "@/lib/form/file-upload.client"
import {
    type FormSchemaDoc as FormSchemaDocument,
    FormSchemaDoc as FormSchemaValidator,
    MAX_FORM_SUBMISSION_FILES,
    isFieldVisible,
    validateAnswersAgainstSchema,
} from "@/lib/form/schema"
import { publicEnv } from "@/lib/public-env"

import { ClassicFlow } from "./classic-flow"
import { FormShell } from "./form-shell"
import { Notice } from "./notice"
import { OneQuestionFlow } from "./one-question-flow"
import { ThankYouScreen } from "./thank-you-screen"
import { WelcomeScreen } from "./welcome-screen"

const turnstileSiteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY

interface PublicFormData {
    id: string
    title: string
    description: string | null
    schema: FormSchemaDocument | null
    fieldCount: number
    publicKey: string
    active: boolean
    hideBranding: boolean
    closesAt: Date | null
    customKey: boolean
    salt: string | null
    customKeyData: string | null
    customKeyIv: string | null
    allowFileUploads: boolean
}

type Phase = { kind: "welcome" } | { kind: "questions" } | { kind: "thanks" }

type View =
    | { state: "idle" }
    | { state: "uploading"; progress: FormAttachmentProgress }
    | { state: "submitting" }
    | { state: "error"; message: string }

interface Props {
    form: PublicFormData
}

export function FormSubmissionPage({ form }: Props) {
    const [schema, setSchema] = useState<FormSchemaDocument | null>(form.schema)
    const focusedMode = (schema?.displayMode ?? "classic") === "one_question"
    const [answers, setAnswers] = useState<Record<string, unknown>>({})
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
    const [phase, setPhase] = useState<Phase>(() =>
        form.customKey || focusedMode ? { kind: "welcome" } : { kind: "questions" },
    )
    const [view, setView] = useState<View>({ state: "idle" })
    const [pastClose, setPastClose] = useState(() => Boolean(form.closesAt && form.closesAt.getTime() <= Date.now()))
    const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
    const [turnstileRequested, setTurnstileRequested] = useState(false)
    const [turnstileRenderKey, setTurnstileRenderKey] = useState(0)
    const submissionInFlightRef = useRef(false)
    const uploadAbortRef = useRef<AbortController | null>(null)

    const [customKeyProof, setCustomKeyProof] = useState<string | null>(null)
    const isClosed = !form.active || pastClose
    const isPasswordProtected = form.customKey && !schema
    const submitting = view.state === "submitting" || view.state === "uploading"
    const onActiveQuestions = phase.kind === "questions" && !isClosed && !isPasswordProtected

    const resetTurnstile = useCallback(() => {
        setTurnstileToken(null)
        setTurnstileRenderKey((k) => k + 1)
    }, [])

    useEffect(() => {
        if (!form.closesAt || pastClose) return
        let timer: number | undefined
        const schedule = () => {
            const remaining = form.closesAt!.getTime() - Date.now()
            if (remaining <= 0) {
                setPastClose(true)
                return
            }
            timer = window.setTimeout(schedule, Math.min(remaining, 2_147_483_647))
        }
        schedule()
        return () => {
            if (timer !== undefined) window.clearTimeout(timer)
        }
    }, [form.closesAt, pastClose])

    useEffect(() => () => uploadAbortRef.current?.abort(), [])

    const handleAnswersChange = useCallback(
        (next: Record<string, unknown>) => {
            const changedIds = new Set([...Object.keys(answers), ...Object.keys(next)])
            for (const id of [...changedIds]) {
                if (Object.is(answers[id], next[id])) changedIds.delete(id)
            }
            setAnswers(next)
            setFieldErrors((previous) =>
                Object.fromEntries(Object.entries(previous).filter(([id]) => !changedIds.has(id))),
            )
        },
        [answers],
    )

    const onSubmit = useCallback(
        async (verifiedTurnstileToken?: string) => {
            if (!schema) {
                setView({ state: "error", message: "Unlock the form before submitting." })
                return
            }
            const errors = collectFormFieldErrors(schema, answers)
            if (Object.keys(errors).length > 0) {
                setFieldErrors(errors)
                setTurnstileRequested(false)
                setView((current) => (current.state === "error" ? { state: "idle" } : current))
                if (typeof document !== "undefined") {
                    const firstId = schema.fields.find((f) => errors[f.id])?.id
                    if (firstId) {
                        const node = document.querySelector(`[data-field-id="${firstId}"]`)
                        node?.scrollIntoView({ behavior: "smooth", block: "center" })
                    }
                }
                return
            }
            setFieldErrors({})

            const tokenForSubmit = verifiedTurnstileToken ?? turnstileToken
            if (!tokenForSubmit) {
                setTurnstileRequested(true)
                setView((current) => (current.state === "error" ? { state: "idle" } : current))
                return
            }
            if (form.customKey && !customKeyProof) {
                setView({ state: "error", message: "Unlock the form before submitting." })
                return
            }
            if (submissionInFlightRef.current) return
            submissionInFlightRef.current = true
            setView({ state: "submitting" })
            // Set once attachments are uploaded; revoked if the submit then fails
            // so the abandoned upload stops counting against the form's cap.
            let pendingUpload: { uploadToken: string } | null = null
            try {
                const selectedFiles = collectSelectedFiles(schema, answers)
                // Validate everything except file ids (not known yet) before any
                // bytes are encrypted/uploaded, so a bad answer fails fast.
                validateAnswersAgainstSchema(schema, withPlaceholderFileIds(schema, answers))
                const answerDraft = { ...answers }
                let attachedDropId: string | null = null
                let attachmentUploadToken: string | null = null
                let attachmentManifest: { fieldId: string; fileId: string; size: number; mimeType: string }[] = []
                let uploadedFiles: UploadedFormFile[] = []
                let dropKey: string | null = null

                if (selectedFiles.length > 0) {
                    if (!form.allowFileUploads) throw new Error("This form does not accept file uploads")
                    const controller = new AbortController()
                    uploadAbortRef.current = controller
                    let upload
                    try {
                        upload = await uploadFormAttachments({
                            formId: form.id,
                            files: selectedFiles,
                            turnstileToken: tokenForSubmit,
                            customKeyProof,
                            signal: controller.signal,
                            onProgress: (progress) => setView({ state: "uploading", progress }),
                        })
                    } finally {
                        if (uploadAbortRef.current === controller) uploadAbortRef.current = null
                    }
                    pendingUpload = { uploadToken: upload.uploadToken }
                    attachedDropId = upload.dropId
                    attachmentUploadToken = upload.uploadToken
                    uploadedFiles = upload.files
                    dropKey = upload.keyString
                    attachmentManifest = upload.files.map((f) => ({
                        fieldId: f.fieldId,
                        fileId: f.fileId,
                        size: f.encryptedSize,
                        mimeType: f.mimeType,
                    }))
                    for (const field of schema.fields) {
                        if (field.type !== "file") continue
                        const ids = upload.files.filter((f) => f.fieldId === field.id).map((f) => f.fileId)
                        if (ids.length > 0) answerDraft[field.id] = ids
                    }
                }

                setView({ state: "submitting" })
                const cleaned = validateAnswersAgainstSchema(schema, answerDraft)
                const plaintext = JSON.stringify({
                    version: 1,
                    answers: cleaned,
                    attachments:
                        attachedDropId && dropKey
                            ? {
                                  dropId: attachedDropId,
                                  key: dropKey,
                                  files: uploadedFiles.map((f) => ({
                                      fieldId: f.fieldId,
                                      fieldLabel: f.fieldLabel,
                                      fileId: f.fileId,
                                      name: f.originalName,
                                      size: f.originalSize,
                                      mimeType: f.mimeType,
                                  })),
                              }
                            : null,
                })
                const encrypted = await encryptForForm(form.publicKey, plaintext)

                const res = await fetch(`/api/v1/form/${form.id}/submit`, {
                    method: "POST",
                    credentials: "omit",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        ephemeral_pub_key: encrypted.ephemeralPubKey,
                        iv: encrypted.iv,
                        encrypted_payload: encrypted.encryptedPayload,
                        ...(attachedDropId ? { attached_drop_id: attachedDropId } : {}),
                        ...(attachmentUploadToken ? { attachment_upload_token: attachmentUploadToken } : {}),
                        ...(attachmentManifest.length > 0
                            ? {
                                  attachment_manifest: attachmentManifest.map((entry) => ({
                                      field_id: entry.fieldId,
                                      file_id: entry.fileId,
                                      size: entry.size,
                                      mime_type: entry.mimeType,
                                  })),
                              }
                            : {}),
                        ...(!attachedDropId && tokenForSubmit ? { turnstile_token: tokenForSubmit } : {}),
                        ...(customKeyProof ? { custom_key_proof: customKeyProof } : {}),
                    }),
                })
                await readApiData(res, "Submission failed")
                pendingUpload = null
                setView({ state: "idle" })
                setPhase({ kind: "thanks" })
            } catch (err) {
                if (pendingUpload) void revokeFormAttachmentUpload(form.id, pendingUpload.uploadToken)
                resetTurnstile()
                const aborted =
                    err instanceof Error && (err.name === "AbortError" || err.message === "Upload cancelled")
                setView(aborted ? { state: "idle" } : { state: "error", message: readableSubmitError(err) })
            } finally {
                submissionInFlightRef.current = false
            }
        },
        [
            answers,
            form.allowFileUploads,
            form.customKey,
            form.id,
            form.publicKey,
            schema,
            customKeyProof,
            turnstileToken,
            resetTurnstile,
        ],
    )

    const cancelUpload = useCallback(() => {
        uploadAbortRef.current?.abort()
    }, [])

    const handleTurnstileVerify = useCallback(
        (token: string) => {
            setTurnstileToken(token)
            setTurnstileRequested(false)
            void onSubmit(token)
        },
        [onSubmit],
    )

    const submitAnother = useCallback(() => {
        setAnswers({})
        setFieldErrors({})
        setView({ state: "idle" })
        setTurnstileRequested(false)
        resetTurnstile()
        setPhase(focusedMode ? { kind: "welcome" } : { kind: "questions" })
    }, [resetTurnstile, focusedMode])

    return (
        <FormShell showBranding={!form.hideBranding} showFooter={!onActiveQuestions}>
            {phase.kind === "thanks" ? (
                <ThankYouScreen
                    message={schema?.thankYouMessage}
                    onSubmitAnother={!isClosed ? submitAnother : undefined}
                />
            ) : isClosed ? (
                <WelcomeScreen
                    title={form.title}
                    description={form.description}
                    questionCount={form.fieldCount}
                    onStart={() => undefined}
                    showStart={false}
                >
                    <Notice tone="closed" title="This form is closed" className="mt-8">
                        It is no longer accepting new submissions.
                    </Notice>
                </WelcomeScreen>
            ) : isPasswordProtected ? (
                <WelcomeScreen
                    title={form.title}
                    description={form.description}
                    questionCount={form.fieldCount}
                    onStart={() => undefined}
                    showStart={false}
                >
                    <PasswordGate
                        salt={form.salt}
                        customKeyData={form.customKeyData}
                        customKeyIv={form.customKeyIv}
                        onUnlock={async (proof) => {
                            const response = await fetch(`/api/v1/form/${form.id}/unlock`, {
                                method: "POST",
                                credentials: "omit",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ custom_key_proof: proof }),
                            })
                            const data = await readApiData(response, "That password didn't unlock the form.")
                            const unlockedSchema = FormSchemaValidator.parse(
                                (data as { schema?: unknown } | null)?.schema,
                            )
                            setCustomKeyProof(proof)
                            setSchema(unlockedSchema)
                            setPhase(
                                unlockedSchema.displayMode === "one_question"
                                    ? { kind: "welcome" }
                                    : { kind: "questions" },
                            )
                        }}
                    />
                </WelcomeScreen>
            ) : !schema ? (
                <WelcomeScreen
                    title={form.title}
                    description={form.description}
                    questionCount={form.fieldCount}
                    onStart={() => undefined}
                    showStart={false}
                >
                    <Notice tone="closed" title="This form could not be loaded" className="mt-8">
                        Refresh the page or ask the form owner for a new link.
                    </Notice>
                </WelcomeScreen>
            ) : phase.kind === "welcome" ? (
                <WelcomeScreen
                    title={form.title}
                    description={form.description}
                    questionCount={schema.fields.length}
                    onStart={() => setPhase({ kind: "questions" })}
                    disabled={schema.fields.length === 0}
                />
            ) : focusedMode ? (
                <OneQuestionFlow
                    schema={schema}
                    answers={answers}
                    onChange={handleAnswersChange}
                    onSubmit={onSubmit}
                    submitButtonText={schema.submitButtonText}
                    disabled={submitting}
                    bottomSlot={({ isLast }) => (
                        <FocusedFooter
                            isLast={isLast}
                            view={view}
                            turnstileRequested={turnstileRequested}
                            turnstileRenderKey={turnstileRenderKey}
                            onVerify={handleTurnstileVerify}
                            onTurnstileError={() => setTurnstileToken(null)}
                            onTurnstileExpire={() => setTurnstileToken(null)}
                            showBranding={!form.hideBranding}
                            onCancelUpload={cancelUpload}
                        />
                    )}
                />
            ) : (
                <ClassicFlow
                    schema={schema}
                    answers={answers}
                    onChange={handleAnswersChange}
                    fieldErrors={fieldErrors}
                    title={form.title}
                    description={form.description}
                    disabled={submitting}
                    footer={
                        <ClassicFooter
                            schema={schema}
                            view={view}
                            disabled={submitting}
                            turnstileRequested={turnstileRequested}
                            turnstileToken={turnstileToken}
                            turnstileRenderKey={turnstileRenderKey}
                            onVerify={handleTurnstileVerify}
                            onTurnstileError={() => setTurnstileToken(null)}
                            onTurnstileExpire={() => setTurnstileToken(null)}
                            onSubmit={onSubmit}
                            showBranding={!form.hideBranding}
                            onCancelUpload={cancelUpload}
                        />
                    }
                />
            )}
        </FormShell>
    )
}

/** Zod errors carry a raw JSON issue list; never show that to respondents. */
function readableSubmitError(err: unknown): string {
    if (err instanceof ZodError) return "Some answers are invalid. Check your answers and try again."
    return err instanceof Error ? err.message : "Submission failed"
}

/** Stand-in file ids so answers can be validated before files are uploaded. */
function withPlaceholderFileIds(schema: FormSchemaDocument, answers: Record<string, unknown>): Record<string, unknown> {
    const draft = { ...answers }
    for (const field of schema.fields) {
        if (field.type !== "file") continue
        const value = answers[field.id]
        if (Array.isArray(value)) draft[field.id] = value.map((_, index) => `pending-${index}`)
    }
    return draft
}

function collectSelectedFiles(schema: FormSchemaDocument, answers: Record<string, unknown>): SelectedFormFile[] {
    const out: SelectedFormFile[] = []
    for (const field of schema.fields) {
        if (field.type !== "file") continue
        // Hidden questions' answers are dropped on submit; don't upload them.
        if (!isFieldVisible(field, answers)) continue
        const value = answers[field.id]
        const files = Array.isArray(value) ? value.filter(isFile) : []
        if (files.length > field.maxFiles) {
            throw new Error(`"${field.label}" allows at most ${field.maxFiles} files`)
        }
        for (const file of files) {
            if (!mimeAllowed(safeUploadMimeType(file), field.acceptedMimeTypes)) {
                throw new Error(`"${file.name}" is not an allowed file type for "${field.label}"`)
            }
            if (field.maxFileSize && file.size > field.maxFileSize) {
                throw new Error(`"${file.name}" exceeds the max size for "${field.label}"`)
            }
            out.push({ fieldId: field.id, fieldLabel: field.label, file })
        }
    }
    if (out.length > MAX_FORM_SUBMISSION_FILES) {
        throw new Error(
            `You can attach at most ${MAX_FORM_SUBMISSION_FILES} files per submission (you selected ${out.length}). Remove some files and try again.`,
        )
    }
    return out
}

interface FocusedFooterProps {
    isLast: boolean
    view: View
    turnstileRequested: boolean
    turnstileRenderKey: number
    onVerify: (token: string) => void
    onTurnstileError: () => void
    onTurnstileExpire: () => void
    showBranding: boolean
    onCancelUpload: () => void
}

function FocusedFooter({
    isLast,
    view,
    turnstileRequested,
    turnstileRenderKey,
    onVerify,
    onTurnstileError,
    onTurnstileExpire,
    showBranding,
    onCancelUpload,
}: FocusedFooterProps) {
    return (
        <div className="space-y-4">
            {view.state === "error" ? (
                <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{view.message}</span>
                </div>
            ) : null}
            {view.state === "uploading" ? (
                <AttachmentProgress progress={view.progress} onCancel={onCancelUpload} />
            ) : null}
            {view.state === "submitting" ? (
                <div className="mr-4 inline-flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Encrypting…
                </div>
            ) : null}
            {isLast && turnstileRequested ? (
                <Turnstile
                    key={turnstileRenderKey}
                    siteKey={turnstileSiteKey}
                    onVerify={onVerify}
                    onError={onTurnstileError}
                    onExpire={onTurnstileExpire}
                />
            ) : null}
            <p className="text-xs text-muted-foreground">
                <Shield className="mr-1.5 inline-block h-3 w-3 align-[-0.125em]" />
                Encrypted in your browser before it leaves your device.
                {showBranding ? (
                    <>
                        {" "}
                        Powered by{" "}
                        <Link href="/form" target="_blank" rel="noopener noreferrer">
                            anon.li Form.
                        </Link>
                    </>
                ) : null}
            </p>
        </div>
    )
}

interface ClassicFooterProps {
    schema: FormSchemaDocument
    view: View
    disabled: boolean
    turnstileRequested: boolean
    turnstileToken: string | null
    turnstileRenderKey: number
    onVerify: (token: string) => void
    onTurnstileError: () => void
    onTurnstileExpire: () => void
    onSubmit: () => void | Promise<void>
    showBranding: boolean
    onCancelUpload: () => void
}

function ClassicFooter({
    schema,
    view,
    disabled,
    turnstileRequested,
    turnstileToken,
    turnstileRenderKey,
    onVerify,
    onTurnstileError,
    onTurnstileExpire,
    onSubmit,
    showBranding,
    onCancelUpload,
}: ClassicFooterProps) {
    const submitDisabled = disabled || (turnstileRequested && !turnstileToken)
    return (
        <div className="space-y-4">
            {view.state === "error" ? (
                <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{view.message}</span>
                </div>
            ) : null}
            {view.state === "uploading" ? (
                <AttachmentProgress progress={view.progress} onCancel={onCancelUpload} />
            ) : null}
            {turnstileRequested ? (
                <div className="flex justify-center">
                    <Turnstile
                        key={turnstileRenderKey}
                        siteKey={turnstileSiteKey}
                        onVerify={onVerify}
                        onError={onTurnstileError}
                        onExpire={onTurnstileExpire}
                    />
                </div>
            ) : null}
            <Button
                type="button"
                size="lg"
                className="h-12 w-full text-base"
                onClick={() => void onSubmit()}
                disabled={submitDisabled}
            >
                {view.state === "uploading" ? (
                    <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Uploading files…
                    </>
                ) : view.state === "submitting" ? (
                    <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Encrypting…
                    </>
                ) : (
                    schema.submitButtonText
                )}
            </Button>
            <p className="w-full text-center text-xs text-muted-foreground">
                <Shield className="mr-1.5 inline-block h-3 w-3 align-[-0.125em]" />
                Encrypted in your browser before it leaves your device.
                {showBranding ? (
                    <>
                        {" "}
                        Powered by{" "}
                        <Link href="/form" target="_blank" rel="noopener noreferrer">
                            anon.li Form.
                        </Link>
                    </>
                ) : null}
            </p>
        </div>
    )
}

function AttachmentProgress({ progress, onCancel }: { progress: FormAttachmentProgress; onCancel: () => void }) {
    const pct =
        progress.totalChunks > 0
            ? Math.round((progress.uploadedChunks / progress.totalChunks) * 100)
            : progress.phase === "preparing"
              ? 5
              : 0
    return (
        <div
            className="space-y-2 rounded-xl border border-border/60 bg-secondary/30 p-3"
            role="status"
            aria-live="polite"
        >
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span className="truncate">
                    {progress.phase === "preparing" && "Preparing upload"}
                    {progress.phase === "encrypting" && `Encrypting ${progress.currentFileName}`}
                    {progress.phase === "uploading" && `Uploading ${progress.currentFileName}`}
                    {progress.phase === "finalizing" && "Finalizing files"}
                </span>
                <span>{pct}%</span>
            </div>
            <Progress value={pct} className="h-1.5" />
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
                Cancel upload
            </Button>
        </div>
    )
}

function PasswordGate({
    salt,
    customKeyData,
    customKeyIv,
    onUnlock,
}: {
    salt: string | null
    customKeyData: string | null
    customKeyIv: string | null
    onUnlock: (proof: string) => Promise<void>
}) {
    const [password, setPassword] = useState("")
    const [reveal, setReveal] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const inputRef = useRef<HTMLInputElement>(null)
    const ready = Boolean(salt && customKeyData && customKeyIv)

    const onSubmit = async (event: React.SubmitEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (submitting) return
        if (!password || !salt || !customKeyData || !customKeyIv) return
        setSubmitting(true)
        setError(null)
        try {
            const witness = await cryptoService.decryptKeyWithPassword(customKeyData, password, salt, customKeyIv)
            await onUnlock(witness)
        } catch (unlockError) {
            setError(unlockError instanceof Error ? unlockError.message : "That password didn't unlock the form.")
            setPassword("")
            requestAnimationFrame(() => inputRef.current?.focus())
        } finally {
            setSubmitting(false)
        }
    }

    if (!ready) {
        return (
            <Notice tone="lock" title="This form is password-protected" className="mt-8">
                The password material is missing or corrupted. Please ask the form owner to re-set the password.
            </Notice>
        )
    }

    return (
        <form
            onSubmit={onSubmit}
            className="mt-10 max-w-md space-y-4 duration-500 animate-in fade-in slide-in-from-bottom-2"
            aria-busy={submitting}
        >
            <div className="flex items-center gap-2 text-[11px] tracking-wider text-muted-foreground uppercase">
                <Lock className="h-3.5 w-3.5" />
                Password-protected form
            </div>
            <p className="text-sm text-muted-foreground">
                Enter the password the form owner shared with you to continue.
            </p>
            <div className="space-y-2">
                <label htmlFor="form-unlock-password" className="sr-only">
                    Password
                </label>
                <div className="relative">
                    <Input
                        ref={inputRef}
                        id="form-unlock-password"
                        name="password"
                        type={reveal ? "text" : "password"}
                        autoFocus
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) => {
                            setPassword(event.target.value)
                            if (error) setError(null)
                        }}
                        placeholder="Enter password"
                        disabled={submitting}
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? "form-unlock-error" : undefined}
                        className="h-12 pr-11 text-base"
                    />
                    <button
                        type="button"
                        onClick={() => setReveal((v) => !v)}
                        tabIndex={-1}
                        disabled={submitting}
                        aria-label={reveal ? "Hide password" : "Show password"}
                        aria-pressed={reveal}
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                </div>
                {error ? (
                    <p
                        id="form-unlock-error"
                        role="alert"
                        className="flex items-center gap-1.5 text-xs text-destructive"
                    >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        {error}
                    </p>
                ) : null}
            </div>
            <SlowKeyNotice active={submitting} />
            <Button
                type="submit"
                disabled={submitting || password.length === 0}
                className="h-11 w-full sm:w-auto sm:min-w-[10rem]"
            >
                {submitting ? (
                    <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Verifying…
                    </>
                ) : (
                    "Unlock form"
                )}
            </Button>
            <p className="pt-1 text-[11px] text-muted-foreground">
                Lost the password? It can&apos;t be recovered — ask the form owner to share it again or set a new one.
            </p>
        </form>
    )
}
