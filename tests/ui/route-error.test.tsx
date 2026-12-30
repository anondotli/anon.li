import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ logError: vi.fn(), createLogger: vi.fn() }))

vi.mock("@/lib/logger", () => ({
    createLogger: mocks.createLogger.mockImplementation(() => ({ error: mocks.logError })),
}))

import AliasError from "@/app/(dashboard)/dashboard/alias/error"
import BillingError from "@/app/(dashboard)/dashboard/billing/error"
import DropUploadError from "@/app/(marketing)/drop/upload/error"

const error = Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432"), { digest: "abc123" })

beforeEach(() => {
    mocks.logError.mockClear()
    mocks.createLogger.mockClear()
})
afterEach(cleanup)

describe("route error pages", () => {
    it.each([
        ["billing", BillingError, "BillingError"],
        ["drop upload", DropUploadError, "DropUploadError"],
    ])("logs the %s error itself and shows its ID instead of its message", (_name, Page, scope) => {
        const { container } = render(<Page error={error} retry={vi.fn()} />)

        expect(mocks.createLogger).toHaveBeenCalledWith(scope)
        expect(mocks.logError).toHaveBeenCalledWith("Unhandled error", error)
        expect(container.textContent).not.toContain("ECONNREFUSED")
        expect(container.textContent).toContain("abc123")
    })

    it("offers a retry and a way out that is not the page that failed", () => {
        const retry = vi.fn()
        render(<AliasError error={error} retry={retry} />)

        fireEvent.click(screen.getByRole("button", { name: "Try again" }))
        expect(retry).toHaveBeenCalledOnce()
        // /dashboard redirects to /dashboard/alias, so neither would leave it.
        expect(screen.getByRole("link").getAttribute("href")).toBe("/dashboard/settings")
    })
})
