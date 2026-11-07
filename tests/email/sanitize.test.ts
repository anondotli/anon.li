import { describe, it, expect } from "vitest"

import { sanitizeEmailSubject } from "@/lib/email/sanitize"

describe("sanitizeEmailSubject", () => {
    it("should remove newlines and carriage returns", () => {
        expect(sanitizeEmailSubject("Hello\r\nWorld")).toBe("Hello World")
        expect(sanitizeEmailSubject("Test\nSubject")).toBe("Test Subject")
    })

    it("should remove null bytes", () => {
        expect(sanitizeEmailSubject("Hello\0World")).toBe("HelloWorld")
    })

    it("should remove control characters", () => {
        expect(sanitizeEmailSubject("Test\x00\x1F\x7FSubject")).toBe("TestSubject")
    })

    it("should collapse multiple spaces", () => {
        expect(sanitizeEmailSubject("Hello    World")).toBe("Hello World")
    })

    it("should truncate long subjects", () => {
        const longSubject = "a".repeat(150)
        const result = sanitizeEmailSubject(longSubject)
        expect(result.length).toBeLessThanOrEqual(100)
        expect(result.endsWith("...")).toBe(true)
    })

    it("should respect custom max length", () => {
        const result = sanitizeEmailSubject("Hello World", 8)
        expect(result.length).toBeLessThanOrEqual(8)
    })
})
