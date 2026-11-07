import { describe, it, expect } from "vitest"

import { formatBytes } from "@/lib/format"
import { cn } from "@/lib/utils"

describe("cn", () => {
    it("should merge classes correctly", () => {
        expect(cn("bg-red-500", "text-white")).toBe("bg-red-500 text-white")
        expect(cn("px-2 py-1", "p-4")).toBe("p-4")
    })
})

describe("formatBytes", () => {
    it("should format bytes correctly", () => {
        expect(formatBytes(0)).toBe("0 B")
        expect(formatBytes(1024)).toBe("1 KB")
        expect(formatBytes(1024 * 1024)).toBe("1 MB")
        expect(formatBytes(1024 * 1024 * 1024)).toBe("1 GB")
    })

    it("should handle bigint", () => {
        expect(formatBytes(BigInt(1024 * 1024))).toBe("1 MB")
    })

    it("should respect decimal places", () => {
        expect(formatBytes(1536, 1)).toBe("1.5 KB")
        expect(formatBytes(1536, 0)).toBe("2 KB")
    })
})
