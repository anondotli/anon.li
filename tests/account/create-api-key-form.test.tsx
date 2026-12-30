import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
    toast: { success: vi.fn(), error: vi.fn() },
    createApiKeyAction: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: mocks.toast }))
vi.mock("@/actions/api-key", () => ({ createApiKeyAction: mocks.createApiKeyAction }))

import { CreateApiKeyForm } from "@/app/(dashboard)/dashboard/api-keys/create-api-key-form"

const submitButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Create New Key" })

beforeEach(() => vi.clearAllMocks())

describe("CreateApiKeyForm", () => {
    it("locks the button while the key is being created, so a second click can't create another", async () => {
        let finish: (result: { data: { key: string } }) => void = () => {}
        mocks.createApiKeyAction.mockReturnValue(new Promise((resolve) => (finish = resolve)))
        render(<CreateApiKeyForm />)
        fireEvent.change(screen.getByLabelText("Label"), { target: { value: "CI" } })

        await act(async () => {
            fireEvent.click(submitButton())
        })
        expect(submitButton().disabled).toBe(true)

        fireEvent.click(submitButton())
        await act(async () => finish({ data: { key: "ak_secret" } }))

        expect(mocks.createApiKeyAction).toHaveBeenCalledTimes(1)
        expect(submitButton().disabled).toBe(false)
        expect(screen.getByText("ak_secret")).toBeTruthy()
    })

    it("says so when the new key couldn't be copied", async () => {
        Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
        })
        mocks.createApiKeyAction.mockResolvedValue({ data: { key: "ak_secret" } })
        render(<CreateApiKeyForm />)
        fireEvent.change(screen.getByLabelText("Label"), { target: { value: "CI" } })
        await act(async () => {
            fireEvent.click(submitButton())
        })

        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: "Copy API key" }))
        })

        expect(mocks.toast.error).toHaveBeenCalledWith("Failed to copy to clipboard")
    })
})
