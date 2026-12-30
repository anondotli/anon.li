import { describe, expect, it, vi } from "vitest"

import { formatContentDate } from "@/lib/format"

describe("formatContentDate", () => {
    it.each(["America/Los_Angeles", "UTC", "Pacific/Auckland"])("keeps the calendar date in %s", (timeZone) => {
        vi.stubEnv("TZ", timeZone)

        expect(formatContentDate("2026-12-11")).toBe("December 11, 2026")
        expect(formatContentDate("2026-12-01", { year: "numeric", month: "short" })).toBe("Dec 2026")
    })
})
