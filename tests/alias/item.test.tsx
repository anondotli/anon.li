/**
 *
 * Note: These tests require jsdom environment and are designed to run with Vitest.
 * When running with `bun test`, these tests will be skipped.
 * Use `bun run test` to run with Vitest which properly handles jsdom.
 */
import { beforeAll, describe, it, expect, vi } from "vitest"

// Skip tests if running in Bun without DOM environment
const skipInBun = typeof document === "undefined"

// Mock Next.js navigation
vi.mock("next/navigation", () => ({
    useRouter: () => ({
        push: vi.fn(),
        replace: vi.fn(),
        refresh: vi.fn(),
        back: vi.fn(),
        forward: vi.fn(),
        prefetch: vi.fn(),
    }),
    usePathname: () => "/dashboard/alias",
    useSearchParams: () => new URLSearchParams(),
}))

// Radix menus construct a ResizeObserver when they open, which the shared stub does not allow.
class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
}

const { saveAliasMetadata, toastError } = vi.hoisted(() => ({ saveAliasMetadata: vi.fn(), toastError: vi.fn() }))
vi.mock("@/components/alias/alias-metadata-write", () => ({ saveAliasMetadata }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: toastError } }))

// Mock the server actions
vi.mock("@/actions/alias", () => ({
    toggleAliasAction: vi.fn(),
    deleteAliasAction: vi.fn(),
    updateAliasAction: vi.fn(),
    updateAliasEncryptedMetadataAction: vi.fn(),
}))

vi.mock("@/components/vault/vault-provider", () => ({
    useVault: () => ({
        status: "unlocked",
        getVaultKey: () => ({}),
    }),
}))

describe("AliasItem", () => {
    beforeAll(() => {
        vi.stubGlobal("ResizeObserver", ResizeObserverMock)
    })

    const mockAlias = {
        id: "alias_123",
        email: "test@anon.li",
        recipientId: "recipient_123",
        recipient: {
            id: "recipient_123",
            email: "user@example.com",
            pgpFingerprint: null,
        },
        active: true,
        encryptedLabel: null,
        encryptedNote: null,
        legacyLabel: null,
        legacyNote: null,
        emailsReceived: 10,
        emailsBlocked: 2,
        createdAt: new Date(),
        lastEmailAt: new Date(),
    }

    const mockMetadata = {
        label: null,
        note: null,
        labelStatus: "empty" as const,
        noteStatus: "empty" as const,
    }

    it("renders alias information correctly", async () => {
        if (skipInBun) {
            // Skip test in Bun - requires jsdom
            expect(true).toBe(true)
            return
        }

        const { render, screen } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")

        render(<AliasItem alias={mockAlias} metadata={mockMetadata} />)

        expect(screen.getByText("test@anon.li")).toBeDefined()
        expect(screen.getByText("Active")).toBeDefined()
    })

    it("has accessible buttons", async () => {
        if (skipInBun) {
            expect(true).toBe(true)
            return
        }

        const { render, screen } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")

        render(<AliasItem alias={mockAlias} metadata={mockMetadata} />)

        const copyButtons = screen.getAllByLabelText(`Copy ${mockAlias.email}`)
        expect(copyButtons.length).toBeGreaterThan(0)

        const toggleSwitches = screen.getAllByLabelText("Pause alias")
        expect(toggleSwitches.length).toBeGreaterThan(0)
    })

    it("should have aria-labels for icon-only buttons", async () => {
        if (skipInBun) {
            expect(true).toBe(true)
            return
        }

        const { render, screen } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")

        render(<AliasItem alias={mockAlias} metadata={mockMetadata} />)

        const optionsButtons = screen.getAllByLabelText("Alias options")
        expect(optionsButtons.length).toBeGreaterThan(0)
    })

    it("has a details toggle that opens and closes the panel", async () => {
        const { render, screen, fireEvent, cleanup } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")
        cleanup()

        render(<AliasItem alias={mockAlias} metadata={mockMetadata} />)

        const expand = screen.getByRole("button", { name: "Expand alias details" })
        expect(expand.getAttribute("aria-expanded")).toBe("false")
        fireEvent.click(expand)

        const collapse = screen.getByRole("button", { name: "Collapse alias details" })
        expect(collapse.getAttribute("aria-expanded")).toBe("true")
        expect(screen.getByText("Forwarding to")).toBeDefined()
        fireEvent.click(collapse)
        expect(screen.getByRole("button", { name: "Expand alias details" })).toBeDefined()
    })

    it("shows the taken-down state and locks the toggle", async () => {
        const { render, screen, cleanup } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")
        cleanup()

        render(<AliasItem alias={{ ...mockAlias, active: false, takenDownAt: new Date() }} metadata={mockMetadata} />)

        expect(screen.getByText("Disabled by anon.li")).toBeDefined()
        expect(screen.getByText(/violating our terms of service/)).toBeDefined()
        for (const toggle of screen.getAllByLabelText("Activate alias")) {
            expect(toggle.hasAttribute("disabled")).toBe(true)
        }
    })

    it("offers Delete except for a taken-down alias, which the server refuses to delete", async () => {
        const { render, screen, fireEvent, cleanup } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")
        const openMenu = () =>
            fireEvent.keyDown(screen.getByRole("button", { name: "Alias options" }), { key: "Enter" })
        cleanup()

        const { unmount } = render(
            <AliasItem alias={{ ...mockAlias, active: false, takenDownAt: new Date() }} metadata={mockMetadata} />,
        )
        openMenu()
        expect(screen.getByRole("menuitem", { name: "Edit label" })).toBeDefined()
        expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull()
        unmount()

        render(<AliasItem alias={mockAlias} metadata={mockMetadata} />)
        openMenu()
        fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }))
        expect(screen.getByRole("dialog").textContent).toContain("Only you can create this address again.")
        cleanup()
    })

    it("asks to try again, not to unlock the vault, when saving a label fails", async () => {
        const { act, render, screen, fireEvent, cleanup } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")
        saveAliasMetadata.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        cleanup()

        render(<AliasItem alias={mockAlias} metadata={mockMetadata} />)
        fireEvent.keyDown(screen.getByRole("button", { name: "Alias options" }), { key: "Enter" })
        fireEvent.click(screen.getByRole("menuitem", { name: "Edit label" }))
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Save" }))
        })

        expect(toastError).toHaveBeenCalledWith("Couldn't save. Please try again.")
        cleanup()
    })

    it("hides forwarding controls from team members who cannot change them", async () => {
        const { render, screen, fireEvent, cleanup } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")
        cleanup()

        const recipients = [
            { id: "recipient_123", email: "user@example.com", verified: true, isDefault: true, pgpFingerprint: null },
            {
                id: "recipient_456",
                email: "second@example.com",
                verified: true,
                isDefault: false,
                pgpFingerprint: null,
            },
        ]
        render(<AliasItem alias={mockAlias} metadata={mockMetadata} recipients={recipients} canManage={false} />)

        fireEvent.click(screen.getByRole("button", { name: "Expand alias details" }))
        expect(screen.queryByRole("button", { name: "Change" })).toBeNull()
        expect(
            screen.getByText("Only team admins can pause or delete this alias, or change where it forwards."),
        ).toBeDefined()
    })

    it.each([true, false])("offers deleting and pausing only to those the server lets (%s)", async (canManage) => {
        const { render, screen, fireEvent } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")

        render(<AliasItem alias={mockAlias} metadata={mockMetadata} canManage={canManage} />)

        for (const toggle of screen.getAllByRole<HTMLButtonElement>("switch", { name: "Pause alias" })) {
            expect(toggle.disabled).toBe(!canManage)
        }
        fireEvent.keyDown(screen.getByRole("button", { name: "Alias options" }), { key: "Enter" })
        expect(screen.getByRole("menuitem", { name: "Edit label" })).toBeDefined()
        expect(screen.queryByRole("menuitem", { name: "Delete" }) !== null).toBe(canManage)
    })

    it("shows every forwarding recipient and preserves them when editing", async () => {
        const { render, screen, fireEvent, waitFor, cleanup } = await import("@testing-library/react")
        const { AliasItem } = await import("@/components/alias")
        cleanup()
        const { updateAliasAction } = await import("@/actions/alias")
        ;(updateAliasAction as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true })

        const recipients = [
            { id: "recipient_123", email: "user@example.com", verified: true, isDefault: true, pgpFingerprint: null },
            {
                id: "recipient_456",
                email: "second@example.com",
                verified: true,
                isDefault: false,
                pgpFingerprint: null,
            },
            { id: "recipient_789", email: "third@example.com", verified: true, isDefault: false, pgpFingerprint: null },
        ]
        const alias = {
            ...mockAlias,
            aliasRecipients: [
                {
                    isPrimary: true,
                    recipient: { id: "recipient_123", email: "user@example.com", pgpFingerprint: null },
                },
                {
                    isPrimary: false,
                    recipient: { id: "recipient_456", email: "second@example.com", pgpFingerprint: null },
                },
            ],
        }

        render(<AliasItem alias={alias} metadata={mockMetadata} recipients={recipients} />)

        // Main row indicates the extra recipient.
        expect(screen.getByText("+1")).toBeDefined()

        fireEvent.click(screen.getByRole("button", { name: "Expand alias details" }))
        expect(screen.getAllByText("second@example.com").length).toBeGreaterThan(0)

        fireEvent.click(screen.getByRole("button", { name: "Change" }))
        const third = screen.getByRole("checkbox", { name: /third@example.com/ })
        fireEvent.click(third)
        fireEvent.click(screen.getByRole("button", { name: "Save" }))

        await waitFor(() => {
            expect(updateAliasAction).toHaveBeenCalledWith("alias_123", {
                recipientIds: ["recipient_123", "recipient_456", "recipient_789"],
            })
        })
    })
})
