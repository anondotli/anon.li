"use client"

import {
    AlertTriangle,
    ArrowLeft,
    CalendarClock,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Code2,
    Eye,
    Hash,
    Inbox,
    LayoutList,
    ListOrdered,
    Lock,
    Loader2,
    Power,
    Save,
    Settings2,
    ShieldCheck,
    Sparkles,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"

import { createFormAction, updateFormAction, type CreateFormActionResult } from "@/actions/form"
import { ClassicFlow } from "@/components/form/public/classic-flow"
import { QuestionFrame } from "@/components/form/public/question-frame"
import { useVisibleFormFields } from "@/components/form/use-visible-form-fields"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { UpgradeRequiredDialog } from "@/components/upgrade/upgrade-required-dialog"
import { useVault } from "@/components/vault/vault-provider"
import type { FormEntitlements } from "@/config/plans"
import { authClient } from "@/lib/auth/client"
import { generateKeypair } from "@/lib/crypto/asymmetric"
import type { UpgradeRequiredDetails } from "@/lib/errors"
import {
    FormSchemaDoc,
    EMPTY_FORM_SCHEMA,
    serializeSchema,
    withFormMeta,
    type FormSchemaDoc as FormSchemaDocType,
} from "@/lib/form/schema"
import { cn } from "@/lib/utils"
import { wrapVaultPayload, base64UrlToArrayBuffer } from "@/lib/vault/crypto"
import { TEAM_KEY_MISSING_MESSAGE } from "@/lib/vault/messages"
import { withOrgKeyGenerationRetry } from "@/lib/vault/org-vault.client"

import { FormBlocksEditor } from "./blocks-editor"
import { buildFormInput } from "./form-input"
import { FormPasswordDialog, type PasswordPayload } from "./form-password-dialog"

type EditorMode = "build" | "preview" | "json"
type BuilderMode = "create" | "edit"
type BuilderLimits = Pick<FormEntitlements, "removeBranding" | "customKey" | "maxSubmissionFileSize">
type FormTier = "free" | "plus" | "pro"

interface EditableFormInitial {
    id: string
    title: string
    description: string | null
    schema: FormSchemaDocType
    allowFileUploads: boolean
    maxSubmissions: number | null
    closesAt: string | null
    hideBranding: boolean
    submissionsCount: number
    notifyOnSubmission: boolean
    customKey: boolean
    disabledByUser: boolean
}

interface FormBuilderPageProps {
    mode?: BuilderMode
    initialForm?: EditableFormInitial
    limits?: BuilderLimits
    /** Owner's current form tier — used to power the inline upgrade prompts. */
    currentTier?: FormTier
}

const DEFAULT_LIMITS: BuilderLimits = {
    removeBranding: false,
    customKey: false,
    maxSubmissionFileSize: 0,
}

export function FormBuilderPage({
    mode = "create",
    initialForm,
    limits = DEFAULT_LIMITS,
    currentTier = "free",
}: FormBuilderPageProps) {
    const router = useRouter()
    const vault = useVault()
    // In a team context the form is org-owned: its private key is wrapped to the
    // shared org vault key so every member can decrypt submissions.
    const { data: activeOrg } = authClient.useActiveOrganization()
    const organizationId = activeOrg?.id ?? null
    const isEdit = mode === "edit"
    const initialSchema = initialForm?.schema ?? EMPTY_FORM_SCHEMA

    const [title, setTitle] = useState(initialForm?.title ?? "")
    const [description, setDescription] = useState(initialForm?.description ?? "")
    const [schema, setSchema] = useState<FormSchemaDocType>(initialSchema)
    const [rawJson, setRawJson] = useState(() =>
        serializeSchema(
            withFormMeta(initialSchema, {
                title: initialForm?.title ?? "",
                description: initialForm?.description ?? "",
                notifyOnSubmission: initialForm?.notifyOnSubmission ?? true,
            }),
        ),
    )
    const [jsonError, setJsonError] = useState<string | null>(null)
    const [editorMode, setEditorMode] = useState<EditorMode>("build")
    const [hideBranding, setHideBranding] = useState(Boolean(initialForm?.hideBranding && limits.removeBranding))
    const [maxSubmissions, setMaxSubmissions] = useState(
        initialForm?.maxSubmissions != null ? String(initialForm.maxSubmissions) : "",
    )
    const [closesAt, setClosesAt] = useState(() => isoToDateTimeLocal(initialForm?.closesAt ?? null))
    const [notifyOnSubmission, setNotifyOnSubmission] = useState(initialForm?.notifyOnSubmission ?? true)
    const [formActive, setFormActive] = useState(!(initialForm?.disabledByUser ?? false))
    const [passwordEnabled, setPasswordEnabled] = useState(initialForm?.customKey ?? false)
    const [passwordPayload, setPasswordPayload] = useState<PasswordPayload | null>(null)
    const [passwordChanged, setPasswordChanged] = useState(false)
    const [passwordDialogOpen, setPasswordDialogOpen] = useState(false)
    const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({})
    const [hasChanges, setHasChanges] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [upgradeDetails, setUpgradeDetails] = useState<UpgradeRequiredDetails | null>(null)
    const [previewStep, setPreviewStep] = useState(0)

    const hasSubmissions = (initialForm?.submissionsCount ?? 0) > 0

    useEffect(() => {
        if (!hasChanges) return
        const onBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault()
            event.returnValue = ""
        }
        // beforeunload doesn't fire for client-side navigation, so links in the
        // dashboard around the builder are asked about here. The capture
        // listener is on window because React's own listeners are on document.
        const onLinkClick = (event: MouseEvent) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null
            if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return
            if (link.origin !== window.location.origin || link.pathname === window.location.pathname) return
            if (window.confirm("You have unsaved changes. Leave without saving?")) return
            event.preventDefault()
            event.stopPropagation()
        }
        // Back and Forward. Browsers without the Navigation API leave without asking.
        const onTraverse = (event: NavigateEvent) => {
            if (event.navigationType !== "traverse" || !event.cancelable || event.hashChange) return
            if (!window.confirm("You have unsaved changes. Leave without saving?")) event.preventDefault()
        }
        const navigation = "navigation" in window ? window.navigation : null
        window.addEventListener("beforeunload", onBeforeUnload)
        window.addEventListener("click", onLinkClick, true)
        navigation?.addEventListener("navigate", onTraverse)
        return () => {
            navigation?.removeEventListener("navigate", onTraverse)
            window.removeEventListener("beforeunload", onBeforeUnload)
            window.removeEventListener("click", onLinkClick, true)
        }
    }, [hasChanges])

    const markChanged = useCallback(() => setHasChanges(true), [])

    const updateSchema = useCallback((next: FormSchemaDocType) => {
        setSchema(next)
        setPreviewAnswers({})
        setHasChanges(true)
    }, [])

    // Parses the raw JSON editor text into a valid FormSchemaDoc. The schema
    // requires a non-empty `title`, but on a brand-new form the title may still
    // be blank while the user works in the JSON tab — and it's really form
    // metadata, not a field. A benign placeholder is substituted purely to pass
    // validation; the canonical title is the intro state and is re-applied by
    // buildFormInput/withFormMeta on save, so the placeholder never reaches the
    // database. `suppliedTitle` reports whether the user provided one, so callers
    // can decide whether to update the visible title input.
    const parseJsonDraft = useCallback((raw: string): { parsed: FormSchemaDocType; suppliedTitle: string } | null => {
        try {
            const obj = JSON.parse(raw) as Record<string, unknown>
            const suppliedTitle = typeof obj.title === "string" ? obj.title.trim() : ""
            const parsed = FormSchemaDoc.parse({
                ...obj,
                title: suppliedTitle || "Untitled form",
            })
            return { parsed, suppliedTitle }
        } catch (err) {
            setJsonError(err instanceof Error ? err.message : "Invalid JSON")
            return null
        }
    }, [])

    const patchSchema = useCallback(
        (patch: Partial<FormSchemaDocType>) => {
            let base = schema
            if (editorMode === "json") {
                const draft = parseJsonDraft(rawJson)
                if (!draft) return
                base = draft.parsed
                if (draft.suppliedTitle) setTitle(draft.suppliedTitle)
                setDescription(base.description ?? "")
                setNotifyOnSubmission(base.notifyOnSubmission)
                setJsonError(null)
            }
            const next = { ...base, ...patch }
            updateSchema(next)
            if (editorMode === "json") {
                setRawJson(serializeSchema(next))
            }
        },
        [editorMode, rawJson, schema, updateSchema, parseJsonDraft],
    )

    // Returns the committed values too: the state setters below don't land
    // until the next render, so a caller in the same tick (handleSave) must use
    // these rather than its stale title/description/notify closure.
    const commitJsonDraft = useCallback(() => {
        const draft = parseJsonDraft(rawJson)
        if (!draft) return null
        const { parsed, suppliedTitle } = draft
        const committed = {
            schema: parsed,
            title: suppliedTitle || title,
            description: parsed.description ?? "",
            notifyOnSubmission: parsed.notifyOnSubmission,
        }
        setSchema(parsed)
        if (suppliedTitle) setTitle(suppliedTitle)
        setDescription(committed.description)
        setNotifyOnSubmission(committed.notifyOnSubmission)
        setJsonError(null)
        return committed
    }, [rawJson, parseJsonDraft, title])

    const handleEditorModeChange = (next: string) => {
        const nextMode = next as EditorMode
        if (nextMode === "json") {
            setRawJson(serializeSchema(withFormMeta(schema, { title, description, notifyOnSubmission })))
            setJsonError(null)
            setEditorMode("json")
            return
        }
        if (editorMode === "json" && !commitJsonDraft()) {
            return
        }
        setEditorMode(nextMode)
    }

    const saveLabel = isEdit ? "Save changes" : "Create form"
    const disabled = submitting
    // The JSON draft carries its own title; handleSave reports a missing one.
    const canSave = !disabled && (editorMode === "json" || title.trim().length > 0)

    const handleSave = async () => {
        // In JSON mode the draft holds the authoritative title, description and
        // `notifyOnSubmission`, and their setters haven't landed by the time we
        // read the closure below. Take them straight from the committed draft so
        // JSON-tab edits aren't reverted to the stale intro/toggle values.
        const committed = editorMode === "json" ? commitJsonDraft() : null
        if (editorMode === "json" && !committed) {
            toast.error("Fix the JSON before saving")
            return
        }

        const input = buildFormInput({
            title: committed?.title ?? title,
            description: committed?.description ?? description,
            schema: committed?.schema ?? schema,
            hideBranding,
            maxSubmissions,
            closesAt,
            notifyOnSubmission: committed?.notifyOnSubmission ?? notifyOnSubmission,
            disabledByUser: !formActive,
            passwordEnabled,
            passwordPayload,
            passwordChanged,
            isEdit,
        })

        if ("error" in input) {
            toast.error(input.error)
            return
        }

        setSubmitting(true)
        try {
            if (isEdit && initialForm) {
                const result = await updateFormAction(initialForm.id, input.data)
                if (result.error) {
                    handleActionError(result.error, result.code, result.upgrade, setUpgradeDetails)
                    return
                }
                toast.success("Form saved")
                setSchema(input.data.schema)
                setRawJson(serializeSchema(input.data.schema))
                setNotifyOnSubmission(input.data.notifyOnSubmission)
                setHasChanges(false)
                setPasswordChanged(false)
                router.refresh()
                return
            }

            const vaultKey = vault.getVaultKey()
            if (!vaultKey || !vault.vaultId || vault.vaultGeneration == null) {
                toast.error("Please unlock your vault first")
                return
            }

            const keypair = await generateKeypair()
            const privateKeyBytes = base64UrlToArrayBuffer(keypair.privateKey)

            const vaultId = vault.vaultId
            const vaultGeneration = vault.vaultGeneration

            // Fetches the team key on every call, so a retry after a rotation on
            // another device wraps the form key with the current one.
            const create = async (): Promise<CreateFormActionResult> => {
                const handle = organizationId ? await vault.getOrgVaultKeyHandle(organizationId) : null
                if (organizationId && !handle) return { error: TEAM_KEY_MISSING_MESSAGE }

                return createFormAction({
                    ...input.data,
                    description: input.data.description ?? undefined,
                    salt: input.data.salt ?? undefined,
                    customKeyData: input.data.customKeyData ?? undefined,
                    customKeyIv: input.data.customKeyIv ?? undefined,
                    customKeyVerifier: input.data.customKeyVerifier ?? undefined,
                    publicKey: keypair.publicKey,
                    wrappedPrivateKey: await wrapVaultPayload(privateKeyBytes, handle?.key ?? vaultKey),
                    vaultGeneration,
                    vaultId,
                    ...(organizationId && handle
                        ? { orgKeyGeneration: handle.generation, orgKeyOrganizationId: organizationId }
                        : {}),
                })
            }
            const result = organizationId ? await withOrgKeyGenerationRetry(organizationId, create) : await create()

            if (result.error) {
                handleActionError(result.error, result.code, result.upgrade, setUpgradeDetails)
                return
            }
            if (result.formId) {
                toast.success("Form created")
                router.push(`/dashboard/form/${result.formId}`)
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to save form")
        } finally {
            setSubmitting(false)
        }
    }

    const fieldCount = schema.fields.length

    const settingsContent = (
        <SettingsPanel
            schema={schema}
            disabled={disabled}
            isEdit={isEdit}
            hideBranding={hideBranding}
            removeBrandingAllowed={limits.removeBranding}
            customKeyAllowed={limits.customKey}
            currentTier={currentTier}
            onShowUpgrade={setUpgradeDetails}
            maxSubmissions={maxSubmissions}
            closesAt={closesAt}
            notifyOnSubmission={notifyOnSubmission}
            formActive={formActive}
            passwordEnabled={passwordEnabled}
            passwordPending={
                passwordEnabled && !passwordPayload && !(isEdit && initialForm?.customKey && !passwordChanged)
            }
            onPatchSchema={patchSchema}
            onToggleHideBranding={(checked) => {
                setHideBranding(checked)
                markChanged()
            }}
            onMaxSubmissionsChange={(value) => {
                setMaxSubmissions(value)
                markChanged()
            }}
            onClosesAtChange={(value) => {
                setClosesAt(value)
                markChanged()
            }}
            onNotifyChange={(checked) => {
                setNotifyOnSubmission(checked)
                markChanged()
            }}
            onActiveChange={(checked) => {
                setFormActive(checked)
                markChanged()
            }}
            onPasswordToggle={(checked) => {
                if (checked && !limits.customKey) {
                    setUpgradeDetails({
                        scope: "form_custom_key",
                        currentTier,
                        suggestedTier: "plus",
                    })
                    return
                }
                setPasswordEnabled(checked)
                setPasswordChanged(true)
                if (!checked) setPasswordPayload(null)
                else setPasswordDialogOpen(true)
                markChanged()
            }}
            onPasswordEdit={() => setPasswordDialogOpen(true)}
        />
    )

    return (
        <>
            <UpgradeRequiredDialog
                open={upgradeDetails !== null}
                onOpenChange={(open) => {
                    if (!open) setUpgradeDetails(null)
                }}
                details={upgradeDetails}
            />

            <FormPasswordDialog
                open={passwordDialogOpen}
                onOpenChange={(open) => {
                    setPasswordDialogOpen(open)
                    if (!open && passwordEnabled && !passwordPayload && !(isEdit && initialForm?.customKey)) {
                        // User opened the dialog from enabling the toggle but cancelled — revert.
                        setPasswordEnabled(false)
                        setPasswordChanged(true)
                    }
                }}
                onApply={(payload) => {
                    setPasswordPayload(payload)
                    setPasswordEnabled(true)
                    setPasswordChanged(true)
                    setPasswordDialogOpen(false)
                    markChanged()
                }}
                hasExistingPassword={passwordEnabled && Boolean(initialForm?.customKey)}
            />

            <div className="mx-auto w-full max-w-[1600px]">
                <div className="flex items-center justify-between gap-3 px-4 pb-4 sm:px-6">
                    <Button
                        variant="ghost"
                        size="sm"
                        asChild
                        className="-ml-2 h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                    >
                        <Link href="/dashboard/form">
                            <ArrowLeft className="h-4 w-4" />
                            All forms
                        </Link>
                    </Button>
                    <div className="flex items-center gap-3">
                        <span className="hidden items-center gap-1.5 text-[11px] tracking-wider text-muted-foreground uppercase sm:inline-flex">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            End-to-end encrypted
                        </span>
                        <Button type="button" onClick={handleSave} disabled={!canSave} size="sm" className="gap-1.5">
                            {submitting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Save className="h-3.5 w-3.5" />
                            )}
                            {submitting ? "Saving…" : saveLabel}
                        </Button>
                    </div>
                </div>

                {isEdit && hasSubmissions ? (
                    <div className="px-4 pb-4 sm:px-6">
                        <Alert variant="warning" className="rounded-lg">
                            <AlertTriangle className="h-4 w-4" />
                            <AlertTitle>Live form with submissions</AlertTitle>
                            <AlertDescription>
                                Edits apply to the public form immediately. Existing encrypted submissions keep their
                                original field IDs.
                            </AlertDescription>
                        </Alert>
                    </div>
                ) : null}

                <div className="grid gap-0 px-4 pb-24 sm:px-6 lg:gap-10 xl:grid-cols-[minmax(0,1fr)_320px]">
                    <div className="mx-auto w-full max-w-3xl min-w-0">
                        <Tabs value={editorMode} onValueChange={handleEditorModeChange}>
                            <div className="mb-8">
                                <TabsList className="h-9 bg-secondary/60">
                                    <TabsTrigger value="build" className="gap-1.5 text-xs">
                                        <Settings2 className="h-3.5 w-3.5" />
                                        Build
                                    </TabsTrigger>
                                    <TabsTrigger value="preview" className="gap-1.5 text-xs">
                                        <Eye className="h-3.5 w-3.5" />
                                        Preview
                                    </TabsTrigger>
                                    <TabsTrigger value="json" className="gap-1.5 text-xs">
                                        <Code2 className="h-3.5 w-3.5" />
                                        JSON
                                    </TabsTrigger>
                                </TabsList>
                            </div>

                            <TabsContent value="build" className="mt-0 space-y-8">
                                <CanvasIntro
                                    title={title}
                                    description={description}
                                    disabled={disabled}
                                    fieldCount={fieldCount}
                                    onTitleChange={(value) => {
                                        setTitle(value)
                                        markChanged()
                                    }}
                                    onDescriptionChange={(value) => {
                                        setDescription(value)
                                        markChanged()
                                    }}
                                />
                                <FormBlocksEditor
                                    schema={schema}
                                    onChange={updateSchema}
                                    disabled={disabled}
                                    maxFileSizeLimit={
                                        limits.maxSubmissionFileSize > 0 ? limits.maxSubmissionFileSize : undefined
                                    }
                                />
                            </TabsContent>

                            <TabsContent value="preview" className="mt-0">
                                <PreviewPanel
                                    title={title}
                                    description={description}
                                    schema={schema}
                                    answers={previewAnswers}
                                    onAnswersChange={setPreviewAnswers}
                                    step={previewStep}
                                    onStepChange={setPreviewStep}
                                    disabled={disabled}
                                />
                            </TabsContent>

                            <TabsContent value="json" className="mt-0">
                                <div className="space-y-4 rounded-xl border border-border/60 bg-card p-5 luxury-shadow-sm md:p-6">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="space-y-1">
                                            <p className="font-serif text-lg font-medium tracking-tight">Schema JSON</p>
                                            <p className="text-xs font-light text-muted-foreground">
                                                Edit the schema directly. Switching tabs validates first.
                                            </p>
                                        </div>
                                        <span className="rounded-md border border-border/40 bg-secondary/30 px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase">
                                            Advanced
                                        </span>
                                    </div>
                                    <Textarea
                                        aria-label="Schema JSON"
                                        value={rawJson}
                                        onChange={(event) => {
                                            setRawJson(event.target.value)
                                            setJsonError(null)
                                            markChanged()
                                        }}
                                        rows={24}
                                        className="min-h-[34rem] resize-none border-border/40 font-mono text-xs leading-relaxed"
                                        spellCheck={false}
                                        disabled={disabled}
                                    />
                                    {jsonError ? (
                                        <Alert variant="destructive">
                                            <AlertTriangle className="h-4 w-4" />
                                            <AlertDescription>{jsonError}</AlertDescription>
                                        </Alert>
                                    ) : null}
                                </div>
                            </TabsContent>
                        </Tabs>
                    </div>

                    <aside className="mx-auto w-full max-w-3xl xl:mx-0 xl:max-w-none">{settingsContent}</aside>
                </div>
            </div>

            <span className="sr-only" aria-live="polite">
                {fieldCount === 0 ? "No questions yet" : `${fieldCount} ${fieldCount === 1 ? "question" : "questions"}`}
            </span>
        </>
    )
}

function CanvasIntro({
    title,
    description,
    disabled,
    fieldCount,
    onTitleChange,
    onDescriptionChange,
}: {
    title: string
    description: string
    disabled?: boolean
    fieldCount: number
    onTitleChange: (value: string) => void
    onDescriptionChange: (value: string) => void
}) {
    return (
        <section className="space-y-5 border-b border-border/40 pb-8">
            <span className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
                Form intro · {String(fieldCount).padStart(2, "0")} {fieldCount === 1 ? "question" : "questions"}
            </span>
            <div className="space-y-3">
                <Label htmlFor="canvas-title" className="sr-only">
                    Form title
                </Label>
                <AutoGrowInput
                    id="canvas-title"
                    value={title}
                    onChange={onTitleChange}
                    disabled={disabled}
                    placeholder="Untitled form"
                    maxLength={200}
                    className="font-serif text-4xl leading-[1.1] font-medium tracking-tight sm:text-5xl"
                />
                <Label htmlFor="canvas-description" className="sr-only">
                    Description
                </Label>
                <Textarea
                    id="canvas-description"
                    value={description}
                    onChange={(event) => onDescriptionChange(event.target.value)}
                    placeholder="Write a short intro for respondents (optional)…"
                    disabled={disabled}
                    rows={2}
                    className="resize-y border-transparent bg-transparent px-0 text-base leading-relaxed font-light text-muted-foreground shadow-none transition-colors hover:text-foreground focus-visible:border-transparent focus-visible:text-foreground focus-visible:ring-0"
                    maxLength={2000}
                />
            </div>
        </section>
    )
}

function AutoGrowInput({
    id,
    value,
    onChange,
    disabled,
    placeholder,
    maxLength,
    className,
}: {
    id?: string
    value: string
    onChange: (value: string) => void
    disabled?: boolean
    placeholder?: string
    maxLength?: number
    className?: string
}) {
    const textareaRef = useRef<HTMLTextAreaElement>(null)
    const resizeTextarea = useCallback(() => {
        const textarea = textareaRef.current
        if (!textarea) return

        textarea.style.height = "auto"
        textarea.style.height = `${textarea.scrollHeight}px`
    }, [])

    useLayoutEffect(() => {
        resizeTextarea()
    }, [resizeTextarea, value])

    useEffect(() => {
        window.addEventListener("resize", resizeTextarea)
        return () => window.removeEventListener("resize", resizeTextarea)
    }, [resizeTextarea])

    return (
        <Textarea
            ref={textareaRef}
            id={id}
            value={value}
            onChange={(event) => onChange(event.target.value.replace(/\n/g, ""))}
            onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault()
            }}
            disabled={disabled}
            placeholder={placeholder}
            maxLength={maxLength}
            rows={1}
            spellCheck={false}
            className={cn(
                "min-h-0 resize-none overflow-hidden border-transparent bg-transparent px-0 py-1 shadow-none transition-colors hover:border-border/50 focus-visible:border-foreground/40 focus-visible:bg-background focus-visible:ring-0",
                className,
            )}
        />
    )
}

interface SettingsPanelProps {
    schema: FormSchemaDocType
    disabled?: boolean
    isEdit: boolean
    hideBranding: boolean
    removeBrandingAllowed: boolean
    customKeyAllowed: boolean
    currentTier: FormTier
    onShowUpgrade: (details: UpgradeRequiredDetails) => void
    maxSubmissions: string
    closesAt: string
    notifyOnSubmission: boolean
    formActive: boolean
    passwordEnabled: boolean
    passwordPending: boolean
    onPatchSchema: (patch: Partial<FormSchemaDocType>) => void
    onToggleHideBranding: (checked: boolean) => void
    onMaxSubmissionsChange: (value: string) => void
    onClosesAtChange: (value: string) => void
    onNotifyChange: (checked: boolean) => void
    onActiveChange: (checked: boolean) => void
    onPasswordToggle: (checked: boolean) => void
    onPasswordEdit: () => void
}

function SettingsPanel({
    schema,
    disabled,
    isEdit,
    hideBranding,
    removeBrandingAllowed,
    customKeyAllowed,
    currentTier,
    onShowUpgrade,
    maxSubmissions,
    closesAt,
    notifyOnSubmission,
    formActive,
    passwordEnabled,
    passwordPending,
    onPatchSchema,
    onToggleHideBranding,
    onMaxSubmissionsChange,
    onClosesAtChange,
    onNotifyChange,
    onActiveChange,
    onPasswordToggle,
    onPasswordEdit,
}: SettingsPanelProps) {
    const displayMode = schema.displayMode ?? "classic"
    // Each section is independently collapsible — multiple can be open at once,
    // and the panel is allowed to have all sections collapsed.
    const [openIds, setOpenIds] = useState<Set<string>>(() => new Set(["experience"]))
    const toggle = (id: string) =>
        setOpenIds((current) => {
            const next = new Set(current)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    return (
        <div className="overflow-hidden rounded-xl border border-border/60 bg-card luxury-shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-border/40 px-4 py-3">
                <h2 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Form settings
                </h2>
                <Settings2 className="h-3.5 w-3.5 text-muted-foreground" />
            </div>

            <div className="divide-y divide-border/40">
                <SettingsSection
                    id="experience"
                    title="Experience"
                    icon={<LayoutList className="h-3.5 w-3.5" />}
                    open={openIds.has("experience")}
                    onToggle={toggle}
                >
                    <DisplayModeToggle
                        value={displayMode}
                        onChange={(mode) => onPatchSchema({ displayMode: mode })}
                        disabled={disabled}
                    />
                </SettingsSection>

                <SettingsSection
                    id="submission"
                    title="Submission"
                    icon={<Inbox className="h-3.5 w-3.5" />}
                    open={openIds.has("submission")}
                    onToggle={toggle}
                >
                    <div className="space-y-3">
                        <div className="space-y-1.5">
                            <Label htmlFor="submit-button-text" className="text-xs">
                                Submit button
                            </Label>
                            <Input
                                id="submit-button-text"
                                value={schema.submitButtonText}
                                onChange={(event) => onPatchSchema({ submitButtonText: event.target.value })}
                                disabled={disabled}
                                placeholder="Submit"
                                maxLength={60}
                                className="h-9"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="thank-you-message" className="text-xs">
                                Thank-you message
                            </Label>
                            <Textarea
                                id="thank-you-message"
                                value={schema.thankYouMessage ?? ""}
                                onChange={(event) =>
                                    onPatchSchema({ thankYouMessage: event.target.value || undefined })
                                }
                                rows={3}
                                placeholder="Shown after a successful submission."
                                disabled={disabled}
                                maxLength={2000}
                                className="resize-none text-sm"
                            />
                        </div>
                        <SwitchRow
                            label="Submission alerts"
                            description="Notify your account email on each response."
                            checked={notifyOnSubmission}
                            onCheckedChange={onNotifyChange}
                            disabled={disabled}
                        />
                    </div>
                </SettingsSection>

                <SettingsSection
                    id="access"
                    title="Access"
                    icon={<Lock className="h-3.5 w-3.5" />}
                    open={openIds.has("access")}
                    onToggle={toggle}
                >
                    <div className="space-y-3">
                        <div className="space-y-2 rounded-lg border border-border/50 bg-background px-3 py-2.5">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 space-y-0.5">
                                    <p id="form-password-toggle-label" className="text-xs font-medium">
                                        Password protection
                                    </p>
                                    <p id="form-password-toggle-desc" className="text-[11px] text-muted-foreground">
                                        {customKeyAllowed
                                            ? "Respondents enter a password to open the form."
                                            : passwordEnabled
                                              ? "Active. You can turn it off, but Plus is required to change or re-enable it."
                                              : "Requires Plus."}
                                    </p>
                                </div>
                                <Switch
                                    checked={passwordEnabled}
                                    onCheckedChange={onPasswordToggle}
                                    // Allow turning OFF an existing password even after a downgrade,
                                    // but block turning a fresh password ON without the entitlement.
                                    disabled={disabled || (!customKeyAllowed && !passwordEnabled)}
                                    aria-labelledby="form-password-toggle-label"
                                    aria-describedby="form-password-toggle-desc"
                                />
                            </div>
                            {!customKeyAllowed && !passwordEnabled ? (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                        onShowUpgrade({
                                            scope: "form_custom_key",
                                            currentTier,
                                            suggestedTier: "plus",
                                        })
                                    }
                                    className="h-8 w-full justify-center gap-1.5 text-xs"
                                >
                                    <Sparkles className="h-3 w-3" />
                                    Upgrade to enable
                                </Button>
                            ) : passwordEnabled && customKeyAllowed ? (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={onPasswordEdit}
                                    disabled={disabled}
                                    className="h-8 w-full justify-center gap-1.5 text-xs"
                                >
                                    <Lock className="h-3 w-3" />
                                    {passwordPending ? "Set password…" : "Change password"}
                                </Button>
                            ) : null}
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="max-submissions" className="text-xs">
                                <span className="inline-flex items-center gap-1.5">
                                    <Hash className="h-3 w-3 text-muted-foreground" />
                                    Max submissions
                                </span>
                            </Label>
                            <Input
                                id="max-submissions"
                                type="number"
                                min={1}
                                value={maxSubmissions}
                                onChange={(event) => onMaxSubmissionsChange(event.target.value)}
                                placeholder="No limit"
                                disabled={disabled}
                                className="h-9"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="closes-at" className="text-xs">
                                <span className="inline-flex items-center gap-1.5">
                                    <CalendarClock className="h-3 w-3 text-muted-foreground" />
                                    Close date
                                </span>
                            </Label>
                            <Input
                                id="closes-at"
                                type="datetime-local"
                                value={closesAt}
                                onChange={(event) => onClosesAtChange(event.target.value)}
                                disabled={disabled}
                                className="h-9"
                            />
                        </div>
                    </div>
                </SettingsSection>

                <SettingsSection
                    id="branding"
                    title="Branding"
                    icon={<Sparkles className="h-3.5 w-3.5" />}
                    open={openIds.has("branding")}
                    onToggle={toggle}
                >
                    <div className="space-y-2 rounded-lg border border-border/50 bg-background px-3 py-2.5">
                        <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 space-y-0.5">
                                <p id="form-branding-toggle-label" className="text-xs font-medium">
                                    Hide anon.li
                                </p>
                                <p id="form-branding-toggle-desc" className="text-[11px] text-muted-foreground">
                                    {removeBrandingAllowed ? "Removes the public footer." : "Requires Pro."}
                                </p>
                            </div>
                            <Switch
                                checked={hideBranding && removeBrandingAllowed}
                                onCheckedChange={(checked) => {
                                    if (checked && !removeBrandingAllowed) {
                                        onShowUpgrade({
                                            scope: "form_branding",
                                            currentTier,
                                            suggestedTier: "pro",
                                        })
                                        return
                                    }
                                    onToggleHideBranding(checked)
                                }}
                                disabled={disabled || !removeBrandingAllowed}
                                aria-labelledby="form-branding-toggle-label"
                                aria-describedby="form-branding-toggle-desc"
                            />
                        </div>
                        {!removeBrandingAllowed ? (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    onShowUpgrade({
                                        scope: "form_branding",
                                        currentTier,
                                        suggestedTier: "pro",
                                    })
                                }
                                className="h-8 w-full justify-center gap-1.5 text-xs"
                            >
                                <Sparkles className="h-3 w-3" />
                                Upgrade to enable
                            </Button>
                        ) : null}
                    </div>
                </SettingsSection>

                {isEdit ? (
                    <SettingsSection
                        id="status"
                        title="Status"
                        icon={<Power className="h-3.5 w-3.5" />}
                        open={openIds.has("status")}
                        onToggle={toggle}
                    >
                        <SwitchRow
                            label="Form is active"
                            description={
                                formActive ? "Public link accepts submissions." : "Public link shows a paused notice."
                            }
                            checked={formActive}
                            onCheckedChange={onActiveChange}
                            disabled={disabled}
                        />
                    </SettingsSection>
                ) : null}
            </div>
        </div>
    )
}

function SettingsSection({
    id,
    title,
    icon,
    children,
    open,
    onToggle,
}: {
    id: string
    title: string
    icon?: ReactNode
    children: ReactNode
    open: boolean
    onToggle: (id: string) => void
}) {
    return (
        <section className="px-1">
            <button
                type="button"
                onClick={() => onToggle(id)}
                aria-expanded={open}
                className="group flex w-full items-center gap-2 rounded-md px-3 py-3 text-left transition-colors hover:bg-secondary/30"
            >
                {icon ? <span className="text-muted-foreground">{icon}</span> : null}
                <h3 className="flex-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    {title}
                </h3>
                <ChevronDown
                    className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", open && "rotate-180")}
                />
            </button>
            {open ? <div className="px-3 pt-1 pb-4">{children}</div> : null}
        </section>
    )
}

function DisplayModeToggle({
    value,
    onChange,
    disabled,
}: {
    value: "classic" | "one_question"
    onChange: (mode: "classic" | "one_question") => void
    disabled?: boolean
}) {
    const options: {
        value: "classic" | "one_question"
        label: string
        description: string
        icon: ReactNode
    }[] = [
        {
            value: "one_question",
            label: "One at a time",
            description: "Guided, step-by-step.",
            icon: <ListOrdered className="h-4 w-4" />,
        },
        {
            value: "classic",
            label: "Classic",
            description: "All on one page.",
            icon: <LayoutList className="h-4 w-4" />,
        },
    ]
    return (
        <div role="radiogroup" aria-label="Form display mode" className="grid gap-2">
            {options.map((opt) => {
                const selected = value === opt.value
                return (
                    <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        onClick={() => onChange(opt.value)}
                        disabled={disabled}
                        aria-checked={selected}
                        className={cn(
                            "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                            selected
                                ? "border-foreground/40 bg-foreground/5"
                                : "border-border/50 bg-background hover:border-border",
                        )}
                    >
                        <span
                            className={cn(
                                "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground",
                                selected ? "bg-foreground text-background" : "bg-secondary",
                            )}
                        >
                            {opt.icon}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-medium">{opt.label}</p>
                            <p className="text-xs text-muted-foreground">{opt.description}</p>
                        </div>
                    </button>
                )
            })}
        </div>
    )
}

function SwitchRow({
    label,
    description,
    checked,
    onCheckedChange,
    disabled,
}: {
    label: string
    description: string
    checked: boolean
    onCheckedChange: (checked: boolean) => void
    disabled?: boolean
}) {
    const id = useId()
    return (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-background px-3 py-2.5">
            <div className="min-w-0 space-y-0.5">
                <p id={`${id}-label`} className="text-xs font-medium">
                    {label}
                </p>
                <p id={`${id}-desc`} className="text-[11px] text-muted-foreground">
                    {description}
                </p>
            </div>
            <Switch
                checked={checked}
                onCheckedChange={onCheckedChange}
                disabled={disabled}
                aria-labelledby={`${id}-label`}
                aria-describedby={`${id}-desc`}
            />
        </div>
    )
}

interface PreviewPanelProps {
    title: string
    description: string
    schema: FormSchemaDocType
    answers: Record<string, unknown>
    onAnswersChange: (next: Record<string, unknown>) => void
    step: number
    onStepChange: (step: number) => void
    disabled?: boolean
}

function PreviewPanel({
    title,
    description,
    schema,
    answers,
    onAnswersChange,
    step,
    onStepChange,
    disabled,
}: PreviewPanelProps) {
    const visibleFields = useVisibleFormFields(schema, answers, onAnswersChange)

    if (schema.fields.length === 0) {
        return (
            <EmptyState
                variant="panel"
                icon={Eye}
                title="Nothing to preview yet"
                description="Add a question in the Build tab to see the live preview."
            />
        )
    }

    if (schema.displayMode === "classic") {
        return (
            <div className="overflow-hidden rounded-xl border border-border/60 bg-background">
                <PreviewBadge label="Classic preview" />
                {/* px-* mirrors the FormShell <main> padding the public form gets for free. */}
                <div className="px-6 sm:px-10">
                    <ClassicFlow
                        schema={schema}
                        answers={answers}
                        onChange={onAnswersChange}
                        disabled={disabled}
                        title={title || "Untitled form"}
                        description={description || null}
                        footer={
                            <div className="flex justify-center">
                                <Button disabled className="h-11 px-8">
                                    {schema.submitButtonText || "Submit"}
                                </Button>
                            </div>
                        }
                    />
                </div>
            </div>
        )
    }

    const clampedStep = Math.min(step, Math.max(0, visibleFields.length - 1))
    const current = visibleFields[clampedStep]
    if (!current) return null
    const isLast = clampedStep === visibleFields.length - 1

    return (
        <div className="overflow-hidden rounded-xl border border-border/60 bg-background">
            <PreviewBadge label="Focused preview" />
            <div className="p-6 sm:p-12">
                <QuestionFrame
                    field={current}
                    value={answers[current.id]}
                    onChange={(v) => onAnswersChange({ ...answers, [current.id]: v })}
                    onAdvance={() => {
                        if (!isLast) onStepChange(clampedStep + 1)
                    }}
                    disabled={disabled}
                    error={null}
                    index={clampedStep + 1}
                    total={visibleFields.length}
                    isLast={isLast}
                    submitLabel={isLast ? schema.submitButtonText || "Submit" : undefined}
                />
                <div className="mt-6 flex items-center justify-between border-t border-border/40 pt-4">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onStepChange(Math.max(0, clampedStep - 1))}
                        disabled={clampedStep === 0}
                        className="h-8 gap-1.5 text-xs text-muted-foreground"
                    >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Previous
                    </Button>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {String(clampedStep + 1).padStart(2, "0")} / {String(visibleFields.length).padStart(2, "0")}
                    </span>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onStepChange(Math.min(visibleFields.length - 1, clampedStep + 1))}
                        disabled={isLast}
                        className="h-8 gap-1.5 text-xs text-muted-foreground"
                    >
                        Next
                        <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                </div>
            </div>
        </div>
    )
}

function PreviewBadge({ label }: { label: string }) {
    return (
        <div className="flex items-center justify-between border-b border-border/40 bg-secondary/30 px-4 py-2 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
            <span className="inline-flex items-center gap-1.5">
                <Eye className="h-3 w-3" />
                {label}
            </span>
            <span className="font-mono tracking-normal text-muted-foreground normal-case">Read-only</span>
        </div>
    )
}

function handleActionError(
    error: string,
    code: string | undefined,
    upgrade: UpgradeRequiredDetails | undefined,
    setUpgradeDetails: (details: UpgradeRequiredDetails) => void,
) {
    if (code === "UPGRADE_REQUIRED" && upgrade) {
        setUpgradeDetails(upgrade)
        return
    }
    toast.error(error)
}

function isoToDateTimeLocal(value: string | null): string {
    if (!value) return ""
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) return ""
    const local = new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60_000)
    return local.toISOString().slice(0, 16)
}
