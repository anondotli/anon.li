import { describe, it, expect } from "vitest"

import { sanitizeDomain } from "@/lib/validations/domain"

describe("sanitizeDomain", () => {
    it("should lowercase the domain", () => {
        expect(sanitizeDomain("EXAMPLE.COM")).toBe("example.com")
    })

    it("should remove protocol", () => {
        expect(sanitizeDomain("https://example.com")).toBe("example.com")
        expect(sanitizeDomain("http://example.com")).toBe("example.com")
    })

    it("should remove path and query", () => {
        expect(sanitizeDomain("example.com/path?query=1")).toBe("example.com")
    })

    it("should remove port", () => {
        expect(sanitizeDomain("example.com:8080")).toBe("example.com")
    })

    it("should only allow valid domain characters", () => {
        // The sanitization removes < > but keeps the text inside
        expect(sanitizeDomain("exam<script>ple.com")).toBe("examscriptple.com")
    })

    it("should remove leading/trailing dots and hyphens", () => {
        expect(sanitizeDomain(".example.com.")).toBe("example.com")
        expect(sanitizeDomain("-example.com-")).toBe("example.com")
    })
})
