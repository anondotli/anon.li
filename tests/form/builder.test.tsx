import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ComponentProps } from "react"
import { toast } from "sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { FormBuilderPage as FormBuilderPageType } from "@/components/form/dashboard/builder-page"
import type { FormSchemaDoc } from "@/lib/form/schema"

const actionMocks = vi.hoisted(() => ({
    createFormAction: vi.fn(),
    updateFormAction: vi.fn(),
}))

const routerMocks = vi.hoisted(() => ({
    push: vi.fn(),
    refresh: vi.fn(),
}))

const vaultMocks = vi.hoisted(() => ({
    getVaultKey: vi.fn(),
}))

vi.mock("next/navigation", () => ({
    useRouter: () => ({
        push: routerMocks.push,
        refresh: routerMocks.refresh,
        back: vi.fn(),
        replace: vi.fn(),
        forward: vi.fn(),
        prefetch: vi.fn(),
    }),
}))

vi.mock("sonner", () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
    },
}))

vi.mock("@/actions/form", () => ({
    createFormAction: actionMocks.createFormAction,
    updateFormAction: actionMocks.updateFormAction,
}))

vi.mock("@/components/vault/vault-provider", () => ({
    useVault: () => ({
        status: "locked",
        vaultId: null,
        vaultGeneration: null,
        getVaultKey: vaultMocks.getVaultKey,
    }),
}))

vi.mock("@/lib/crypto/asymmetric", () => ({
    generateKeypair: vi.fn(),
}))

vi.mock("@/lib/vault/crypto", () => ({
    base64UrlToArrayBuffer: vi.fn(),
    wrapVaultPayload: vi.fn(),
}))

vi.mock("@/lib/crypto/service.client", () => ({
    cryptoService: {
        generateSalt: () => "A".repeat(43),
        arrayBufferToBase64Url: () => "V".repeat(43),
        encryptKeyWithPassword: vi.fn().mockResolvedValue({
            encryptedKey: "x".repeat(79),
            iv: "I".repeat(16),
            salt: "S".repeat(43),
        }),
    },
}))

vi.mock("@/components/upgrade/upgrade-required-dialog", () => ({
    UpgradeRequiredDialog: () => null,
}))

const schema: FormSchemaDoc = {
    version: 1,
    title: "Test form",
    notifyOnSubmission: true,
    displayMode: "classic",
    submitButtonText: "Send",
    thankYouMessage: "Received.",
    fields: [
        {
            id: "email",
            type: "email",
            label: "Email",
            required: true,
        },
    ],
}

const editProps: ComponentProps<typeof FormBuilderPageType> = {
    mode: "edit",
    limits: { removeBranding: true, customKey: true, maxSubmissionFileSize: 10_000_000 },
    initialForm: {
        id: "abc123def456",
        title: "Original form",
        description: null,
        schema,
        allowFileUploads: false,
        maxSubmissions: null,
        closesAt: null,
        hideBranding: false,
        submissionsCount: 0,
        notifyOnSubmission: true,
        customKey: false,
        disabledByUser: false,
    },
}

beforeEach(() => {
    actionMocks.updateFormAction.mockResolvedValue({ success: true, data: { id: "abc123def456" } })
})

afterEach(() => {
    cleanup()
    vi.clearAllMocks()
})

describe("FormBuilderPage", () => {
    it("saves an existing form without requiring the vault", async () => {
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")

        render(
            <FormBuilderPage
                mode="edit"
                limits={{ removeBranding: true, customKey: true, maxSubmissionFileSize: 10_000_000 }}
                initialForm={{
                    id: "abc123def456",
                    title: "Original form",
                    description: "Original description",
                    schema,
                    allowFileUploads: false,
                    maxSubmissions: null,
                    closesAt: null,
                    hideBranding: false,
                    submissionsCount: 2,
                    notifyOnSubmission: true,
                    customKey: false,
                    disabledByUser: false,
                }}
            />,
        )

        fireEvent.change(screen.getByLabelText("Form title"), {
            target: { value: "Edited form" },
        })
        fireEvent.click(screen.getByRole("button", { name: "Save changes" }))

        await waitFor(() => {
            expect(actionMocks.updateFormAction).toHaveBeenCalledWith(
                "abc123def456",
                expect.objectContaining({
                    title: "Edited form",
                    schema: expect.objectContaining({ ...schema, title: "Edited form" }),
                    notifyOnSubmission: true,
                }),
            )
        })

        expect(actionMocks.createFormAction).not.toHaveBeenCalled()
        expect(vaultMocks.getVaultKey).not.toHaveBeenCalled()
        expect(routerMocks.refresh).toHaveBeenCalled()
    })

    it("derives file uploads from file fields", async () => {
        const { buildFormInput } = await import("@/components/form/dashboard/form-input")
        const result = buildFormInput({
            title: "File form",
            description: "",
            schema: {
                version: 1,
                title: "Test form",
                notifyOnSubmission: true,
                displayMode: "classic",
                submitButtonText: "Submit",
                fields: [
                    {
                        id: "files",
                        type: "file",
                        label: "Files",
                        required: false,
                        maxFiles: 1,
                        maxFileSize: 2 * 1024 * 1024,
                    },
                ],
            },
            hideBranding: false,
            maxSubmissions: "",
            closesAt: "",
        })

        expect("data" in result).toBe(true)
        if ("data" in result) {
            expect(result.data.allowFileUploads).toBe(true)
            expect(result.data.schema.fields[0]).toEqual(expect.objectContaining({ maxFileSize: 2 * 1024 * 1024 }))
        }
    })

    it("persists the submission notification toggle", async () => {
        const { buildFormInput } = await import("@/components/form/dashboard/form-input")
        const result = buildFormInput({
            title: "Quiet form",
            description: "",
            schema,
            hideBranding: false,
            maxSubmissions: "",
            closesAt: "",
            notifyOnSubmission: false,
        })

        expect("data" in result).toBe(true)
        if ("data" in result) {
            expect(result.data.notifyOnSubmission).toBe(false)
        }
    })

    it("persists customKey=true when a brand-new password is applied through the dialog", async () => {
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")

        actionMocks.updateFormAction.mockResolvedValue({ success: true, data: { id: "abc123def456" } })

        render(
            <FormBuilderPage
                mode="edit"
                limits={{ removeBranding: true, customKey: true, maxSubmissionFileSize: 10_000_000 }}
                initialForm={{
                    id: "abc123def456",
                    title: "Form to protect",
                    description: null,
                    schema,
                    allowFileUploads: false,
                    maxSubmissions: null,
                    closesAt: null,
                    hideBranding: false,
                    submissionsCount: 0,
                    notifyOnSubmission: true,
                    customKey: false,
                    disabledByUser: false,
                }}
            />,
        )

        // The settings panel groups are collapsed by default; expand "Access" first.
        fireEvent.click(screen.getByRole("button", { name: /^Access/ }))

        // Toggle password on — opens the password dialog.
        const toggle = await screen.findByRole("switch", { name: /password protection/i })
        fireEvent.click(toggle)

        const passwordInput = await screen.findByLabelText(/^Password$/)
        const confirmInput = screen.getByLabelText(/Confirm password/)
        fireEvent.change(passwordInput, { target: { value: "supersecret" } })
        fireEvent.change(confirmInput, { target: { value: "supersecret" } })

        fireEvent.click(screen.getByRole("button", { name: /^Set password$/ }))

        // Dialog should close after apply, and the toggle must remain ON.
        await waitFor(() => {
            expect(screen.queryByLabelText(/Confirm password/)).toBeNull()
        })
        expect(
            (screen.getByRole("switch", { name: /password protection/i }) as HTMLInputElement).getAttribute(
                "aria-checked",
            ),
        ).toBe("true")

        fireEvent.click(screen.getByRole("button", { name: "Save changes" }))

        await waitFor(() => {
            expect(actionMocks.updateFormAction).toHaveBeenCalled()
        })

        const [, payload] = actionMocks.updateFormAction.mock.calls[0]!
        expect(payload.customKey).toBe(true)
        expect(typeof payload.salt).toBe("string")
        expect(typeof payload.customKeyData).toBe("string")
        expect(typeof payload.customKeyIv).toBe("string")
        expect(typeof payload.customKeyVerifier).toBe("string")
    })

    it("disables the password toggle and offers an upgrade for free-plan users", async () => {
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")

        render(
            <FormBuilderPage
                mode="edit"
                limits={{ removeBranding: false, customKey: false, maxSubmissionFileSize: 100_000_000 }}
                currentTier="free"
                initialForm={{
                    id: "abc123def456",
                    title: "Free-tier form",
                    description: null,
                    schema,
                    allowFileUploads: false,
                    maxSubmissions: null,
                    closesAt: null,
                    hideBranding: false,
                    submissionsCount: 0,
                    notifyOnSubmission: true,
                    customKey: false,
                    disabledByUser: false,
                }}
            />,
        )

        fireEvent.click(screen.getByRole("button", { name: /^Access/ }))

        const toggle = await screen.findByRole("switch", { name: /password protection/i })
        expect(toggle.getAttribute("data-disabled")).not.toBeNull()
        expect(screen.getByText(/Requires Plus/)).toBeTruthy()

        // Clicking the toggle is a no-op (disabled) — the dialog must not open.
        fireEvent.click(toggle)
        expect(screen.queryByLabelText(/Confirm password/)).toBeNull()

        // The "Upgrade to enable" button surfaces the upgrade dialog instead.
        fireEvent.click(screen.getByRole("button", { name: /Upgrade to enable/i }))
    })

    it("preserves existing password material when editing without a password change", async () => {
        const { buildFormInput } = await import("@/components/form/dashboard/form-input")
        const result = buildFormInput({
            title: "Protected form",
            description: "",
            schema,
            hideBranding: false,
            maxSubmissions: "",
            closesAt: "",
            isEdit: true,
            passwordEnabled: true,
            passwordChanged: false,
        })

        expect("data" in result).toBe(true)
        if ("data" in result) {
            expect(result.data.customKey).toBeUndefined()
            expect(result.data.salt).toBeUndefined()
            expect(result.data.customKeyData).toBeUndefined()
            expect(result.data.customKeyIv).toBeUndefined()
            expect(result.data.customKeyVerifier).toBeUndefined()
        }
    })

    it("rejects duplicate field IDs before saving", async () => {
        const { buildFormInput } = await import("@/components/form/dashboard/form-input")
        const result = buildFormInput({
            title: "Duplicate fields",
            description: "",
            schema: {
                version: 1,
                title: "Test form",
                notifyOnSubmission: true,
                displayMode: "classic",
                submitButtonText: "Submit",
                fields: [
                    { id: "name", type: "short_text", label: "Name", required: false },
                    { id: "name", type: "short_text", label: "Other name", required: false },
                ],
            } as FormSchemaDoc,
            hideBranding: false,
            maxSubmissions: "",
            closesAt: "",
        })

        expect("error" in result).toBe(true)
        if ("error" in result) expect(result.error).toContain("field ids must be unique")
    })

    it("rejects invalid max submission values", async () => {
        const { buildFormInput } = await import("@/components/form/dashboard/form-input")
        const result = buildFormInput({
            title: "Limited form",
            description: "",
            schema,
            hideBranding: false,
            maxSubmissions: "1.5",
            closesAt: "",
        })

        expect(result).toEqual({ error: "Max submissions must be a positive whole number" })
    })

    it("lets a new form leave the JSON tab while the title is still blank", async () => {
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")
        render(<FormBuilderPage mode="create" />)

        // Jump into the JSON editor and straight back out before typing a title.
        fireEvent.click(screen.getByRole("tab", { name: /json/i }))
        fireEvent.click(screen.getByRole("tab", { name: /build/i }))

        // The schema's required `title` must not block navigation on a fresh form.
        expect(screen.queryByText(/Too small|at least 1 character/i)).toBeNull()
    })

    it("creates a form whose schema still has a blank embedded title", async () => {
        const { buildFormInput } = await import("@/components/form/dashboard/form-input")
        const { EMPTY_FORM_SCHEMA } = await import("@/lib/form/schema")

        // A brand-new form on the Build tab: the intro title is filled in, but the
        // schema state is still EMPTY_FORM_SCHEMA with title "".
        const result = buildFormInput({
            title: "Fresh form",
            description: "",
            schema: EMPTY_FORM_SCHEMA,
            hideBranding: false,
            maxSubmissions: "",
            closesAt: "",
        })

        expect("data" in result).toBe(true)
        if ("data" in result) {
            expect(result.data.title).toBe("Fresh form")
            expect(result.data.schema.title).toBe("Fresh form")
        }
    })

    it("persists notifyOnSubmission when it is edited to false in the JSON", async () => {
        actionMocks.updateFormAction.mockResolvedValue({ success: true, data: { id: "abc123def456" } })
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")

        render(
            <FormBuilderPage
                mode="edit"
                limits={{ removeBranding: true, customKey: true, maxSubmissionFileSize: 10_000_000 }}
                initialForm={{
                    id: "abc123def456",
                    title: "Original title",
                    description: null,
                    schema,
                    allowFileUploads: false,
                    maxSubmissions: null,
                    closesAt: null,
                    hideBranding: false,
                    submissionsCount: 0,
                    notifyOnSubmission: true,
                    customKey: false,
                    disabledByUser: false,
                }}
            />,
        )

        fireEvent.mouseDown(screen.getByRole("tab", { name: /json/i }), { button: 0 })
        await new Promise((r) => setTimeout(r, 50))

        const jsonTextarea = await waitFor(() => {
            const found = Array.from(document.querySelectorAll("textarea")).find((box) =>
                (box as HTMLTextAreaElement).value.includes('"notifyOnSubmission"'),
            )
            expect(found).toBeTruthy()
            return found as HTMLTextAreaElement
        })

        fireEvent.change(jsonTextarea, {
            target: { value: jsonTextarea.value.replace('"notifyOnSubmission": true', '"notifyOnSubmission": false') },
        })
        fireEvent.click(screen.getByRole("button", { name: "Save changes" }))

        await waitFor(() => {
            expect(actionMocks.updateFormAction).toHaveBeenCalledWith(
                "abc123def456",
                expect.objectContaining({
                    notifyOnSubmission: false,
                    schema: expect.objectContaining({ notifyOnSubmission: false }),
                }),
            )
        })
    })

    it("saves title and description edited in the JSON tab without leaving it", async () => {
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")

        render(
            <FormBuilderPage
                mode="edit"
                limits={{ removeBranding: true, customKey: true, maxSubmissionFileSize: 10_000_000 }}
                initialForm={{
                    id: "abc123def456",
                    title: "Original title",
                    description: "Original description",
                    schema,
                    allowFileUploads: false,
                    maxSubmissions: null,
                    closesAt: null,
                    hideBranding: false,
                    submissionsCount: 0,
                    notifyOnSubmission: true,
                    customKey: false,
                    disabledByUser: false,
                }}
            />,
        )

        fireEvent.mouseDown(screen.getByRole("tab", { name: /json/i }), { button: 0 })
        const jsonTextarea = await waitFor(() => {
            const found = Array.from(document.querySelectorAll("textarea")).find((box) =>
                (box as HTMLTextAreaElement).value.includes('"Original title"'),
            )
            expect(found).toBeTruthy()
            return found as HTMLTextAreaElement
        })

        fireEvent.change(jsonTextarea, {
            target: {
                value: jsonTextarea.value
                    .replace('"Original title"', '"JSON title"')
                    .replace('"Original description"', '"JSON description"'),
            },
        })
        fireEvent.click(screen.getByRole("button", { name: "Save changes" }))

        await waitFor(() => {
            expect(actionMocks.updateFormAction).toHaveBeenCalledWith(
                "abc123def456",
                expect.objectContaining({
                    title: "JSON title",
                    description: "JSON description",
                    schema: expect.objectContaining({ title: "JSON title", description: "JSON description" }),
                }),
            )
        })
    })

    it("saves a new form from the JSON tab before its title was typed anywhere else", async () => {
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")
        render(<FormBuilderPage mode="create" />)
        const save = () => screen.getByRole<HTMLButtonElement>("button", { name: "Create form" })
        expect(save().disabled).toBe(true)

        fireEvent.mouseDown(screen.getByRole("tab", { name: /json/i }), { button: 0 })
        const json = await screen.findByLabelText("Schema JSON")
        fireEvent.click(save())
        expect(toast.error).toHaveBeenLastCalledWith("Please add a title")

        fireEvent.change(json, { target: { value: JSON.stringify(schema) } })
        fireEvent.click(save())
        // The title was accepted: the locked vault is the next thing to report.
        await waitFor(() => expect(toast.error).toHaveBeenLastCalledWith("Please unlock your vault first"))
    })

    it("names every switch in the settings panel", async () => {
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")
        render(<FormBuilderPage {...editProps} />)

        for (const section of [/^Submission/, /^Access/, /^Branding/, /^Status/]) {
            fireEvent.click(screen.getByRole("button", { name: section }))
        }

        for (const name of ["Submission alerts", "Password protection", "Hide anon.li", "Form is active"]) {
            expect(screen.getByRole("switch", { name })).toBeTruthy()
        }
        expect(screen.getAllByRole("switch")).toHaveLength(4)
    })
})

describe("leaving the builder with unsaved changes", () => {
    const confirm = vi.fn()
    const onNavigate = vi.fn((event: MouseEvent) => event.preventDefault())

    beforeEach(() => vi.stubGlobal("confirm", confirm))
    afterEach(() => vi.unstubAllGlobals())

    /** The builder next to links outside it, like the dashboard sidebar. */
    async function renderWithSidebar() {
        const { FormBuilderPage } = await import("@/components/form/dashboard/builder-page")
        render(
            <>
                <a href="/dashboard/alias" onClick={(event) => onNavigate(event.nativeEvent)}>
                    Aliases
                </a>
                <a href="/docs" target="_blank" onClick={(event) => onNavigate(event.nativeEvent)}>
                    Docs
                </a>
                <a href="#main-content" onClick={(event) => onNavigate(event.nativeEvent)}>
                    Skip to content
                </a>
                <FormBuilderPage {...editProps} />
            </>,
        )
    }

    function edit() {
        fireEvent.change(screen.getByLabelText("Form title"), { target: { value: "Edited form" } })
    }

    it("stays on the page when the owner declines", async () => {
        confirm.mockReturnValue(false)
        await renderWithSidebar()
        edit()

        // fireEvent returns false when the click's default action was prevented.
        expect(fireEvent.click(screen.getByRole("link", { name: "Aliases" }))).toBe(false)
        expect(onNavigate).not.toHaveBeenCalled()
        expect(confirm).toHaveBeenCalledTimes(1)

        expect(fireEvent.click(screen.getByRole("link", { name: "All forms" }))).toBe(false)
        expect(confirm).toHaveBeenCalledTimes(2)
    })

    it("follows the link when the owner accepts", async () => {
        confirm.mockReturnValue(true)
        await renderWithSidebar()
        edit()

        fireEvent.click(screen.getByRole("link", { name: "Aliases" }))
        expect(confirm).toHaveBeenCalledTimes(1)
        expect(onNavigate).toHaveBeenCalledTimes(1)
    })

    it("asks before the browser's Back button leaves", async () => {
        const navigation = new EventTarget()
        vi.stubGlobal("navigation", navigation)
        const goBack = (navigationType = "traverse") => {
            const event = Object.assign(new Event("navigate", { cancelable: true }), { navigationType })
            return navigation.dispatchEvent(event)
        }
        confirm.mockReturnValue(false)
        await renderWithSidebar()

        expect(goBack()).toBe(true)
        expect(confirm).not.toHaveBeenCalled()

        edit()
        expect(goBack()).toBe(false)
        expect(confirm).toHaveBeenCalledTimes(1)
        // The app's own navigation, such as after saving, is not held up.
        expect(goBack("push")).toBe(true)

        confirm.mockReturnValue(true)
        expect(goBack()).toBe(true)
        expect(confirm).toHaveBeenCalledTimes(2)
    })

    it("does not ask without changes, or for links that keep the page open", async () => {
        await renderWithSidebar()
        fireEvent.click(screen.getByRole("link", { name: "Aliases" }))

        edit()
        fireEvent.click(screen.getByRole("link", { name: "Docs" }))
        fireEvent.click(screen.getByRole("link", { name: "Skip to content" }))
        fireEvent.click(screen.getByRole("link", { name: "Aliases" }), { ctrlKey: true })

        expect(confirm).not.toHaveBeenCalled()
        expect(onNavigate).toHaveBeenCalledTimes(4)
    })
})
