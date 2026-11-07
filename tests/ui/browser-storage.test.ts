/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest"

import { readLocalStorage, writeLocalStorage } from "@/lib/ui/browser-storage"

describe("browser storage helpers", () => {
    afterEach(() => {
        vi.restoreAllMocks()
        window.localStorage.clear()
    })

    it("round-trips values when storage is available", () => {
        writeLocalStorage("k", "v")
        expect(readLocalStorage("k")).toBe("v")
    })

    it("treats blocked storage as empty and never throws", () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new DOMException("The operation is insecure.", "SecurityError")
        })
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new DOMException("Quota exceeded", "QuotaExceededError")
        })

        expect(() => writeLocalStorage("k", "v")).not.toThrow()
        expect(readLocalStorage("k")).toBeNull()
    })
})
