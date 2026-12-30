import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ createAliasAction: vi.fn(), saveAliasMetadata: vi.fn() }))

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/actions/alias", () => ({ createAliasAction: mocks.createAliasAction }))
vi.mock("@/components/alias/alias-metadata-write", () => ({ saveAliasMetadata: mocks.saveAliasMetadata }))
vi.mock("@/components/vault/vault-provider", () => ({ useVault: () => ({ status: "unlocked" }) }))
vi.mock("@/lib/analytics/events", () => ({ analytics: { aliasCreated: vi.fn(), upgradeClicked: vi.fn() } }))

import { CreateAliasDialog } from "@/components/alias"

const domains = [{ id: "d1", domain: "anon.li", verified: true }]
const recipients = [{ id: "r1", email: "me@example.com", verified: true, isDefault: true, pgpFingerprint: null }]

const openDialog = () => fireEvent.click(screen.getByRole("button", { name: /new alias/i }))
const labelField = () => screen.getByLabelText<HTMLInputElement>("Label (optional)")
const submit = () => act(async () => void fireEvent.submit(labelField().closest("form")!))

beforeEach(() => {
    vi.clearAllMocks()
    mocks.saveAliasMetadata.mockResolvedValue({ success: true })
})
afterEach(cleanup)

describe("CreateAliasDialog", () => {
    it("reopens empty after an alias was created", async () => {
        mocks.createAliasAction.mockResolvedValue({ success: true, data: { alias: { id: "a1", email: "x@anon.li" } } })
        render(<CreateAliasDialog domains={domains} recipients={recipients} />)

        openDialog()
        fireEvent.change(labelField(), { target: { value: "Netflix" } })
        await submit()
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

        openDialog()
        expect(labelField().value).toBe("")
    })

    it("keeps the input when creating needs an upgrade", async () => {
        mocks.createAliasAction.mockResolvedValue({
            success: false,
            code: "UPGRADE_REQUIRED",
            error: "Limit reached",
            upgrade: {
                scope: "alias_random",
                currentTier: "free",
                suggestedTier: "plus",
                currentValue: 10,
                limitValue: 10,
            },
        })
        render(<CreateAliasDialog domains={domains} recipients={recipients} />)

        openDialog()
        fireEvent.change(labelField(), { target: { value: "Netflix" } })
        await submit()
        fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" })
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

        openDialog()
        expect(labelField().value).toBe("Netflix")
    })
})
