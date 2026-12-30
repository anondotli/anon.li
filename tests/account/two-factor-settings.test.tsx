/**
 *
 * The 2FA dialogs call server actions inside a transition. A request that never
 * reaches the server must be reported, not replace the settings page: the
 * secret and backup codes on screen would be gone.
 */
import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    toast: { success: vi.fn(), error: vi.fn() },
    status: vi.fn(),
    initiate: vi.fn(),
    verify: vi.fn(),
    disable: vi.fn(),
    regenerate: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("next/image", () => ({ default: () => null }))
vi.mock("@/actions/two-factor", () => ({
    getTwoFactorStatus: mocks.status,
    initiateTwoFactorSetup: mocks.initiate,
    verifyAndEnableTwoFactor: mocks.verify,
    disableTwoFactor: mocks.disable,
    regenerateBackupCodes: mocks.regenerate,
}))

import { TwoFactorSettings } from "@/app/(dashboard)/dashboard/settings/two-factor-settings"

const CONNECTION_ERROR = "Couldn't reach the server. Please try again."

async function click(name: string) {
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name }))
    })
}

async function renderSettings(enabled: boolean) {
    mocks.status.mockResolvedValue({ success: true, enabled })
    await act(async () => {
        render(<TwoFactorSettings />)
    })
}

beforeEach(() => {
    vi.clearAllMocks()
    // input-otp constructs a ResizeObserver on mount and measures with elementFromPoint.
    window.ResizeObserver = class {
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = vi.fn()
    } as unknown as typeof ResizeObserver
    document.elementFromPoint = () => null
})

describe("TwoFactorSettings", () => {
    it("keeps the setup dialog open when verifying fails on the network", async () => {
        mocks.initiate.mockResolvedValue({ success: true, qrCodeDataUrl: "", secret: "SECRET", backupCodes: ["a-1"] })
        mocks.verify.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        await renderSettings(false)

        await click("Enable 2FA")
        await click("Continue")
        await click("I've saved my codes")
        await act(async () => {
            fireEvent.change(screen.getByRole("textbox", { name: "6-digit authentication code" }), {
                target: { value: "123456" },
            })
        })

        expect(mocks.verify).toHaveBeenCalledWith("123456")
        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
        expect(screen.getByText("Set up two-factor authentication")).toBeTruthy()
    })

    it("reports a dropped connection when starting the setup", async () => {
        mocks.initiate.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        await renderSettings(false)

        await click("Enable 2FA")

        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
    })

    it("reports a dropped connection when disabling", async () => {
        mocks.disable.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        await renderSettings(true)

        await click("Disable")
        fireEvent.change(screen.getByLabelText("Verification Code"), { target: { value: "123456" } })
        await click("Disable 2FA")

        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
        expect(screen.getByLabelText("Verification Code")).toBeTruthy()
    })

    it("warns that new backup codes replace the current ones, and survives a dropped connection", async () => {
        mocks.regenerate.mockRejectedValueOnce(new TypeError("Failed to fetch"))
        await renderSettings(true)

        await click("New backup codes")
        expect(screen.getByText(/Your current backup codes will stop working/)).toBeTruthy()

        fireEvent.change(screen.getByLabelText("Verification Code"), { target: { value: "123456" } })
        await click("Generate New Backup Codes")

        expect(mocks.toast.error).toHaveBeenCalledWith(CONNECTION_ERROR)
    })
})
