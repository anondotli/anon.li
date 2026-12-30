import { describe, expect, it, vi } from "vitest"

import { formatDate, formatDateTime } from "@/lib/format"

// The server and the visitor's browser both render client components.
describe.each(["America/Los_Angeles", "UTC", "Pacific/Auckland"])("dates rendered in %s", (timeZone) => {
    it("are in UTC", () => {
        vi.stubEnv("TZ", timeZone)

        expect(formatDateTime("2026-12-26T23:42:00Z")).toBe("26/12/2026, 23:42 UTC")
        expect(formatDateTime("2026-12-26T00:05:00Z")).toBe("26/12/2026, 00:05 UTC")
        expect(formatDate("2026-12-26T23:42:00Z")).toBe("26/12/2026")
        expect(formatDate("2026-12-26T00:05:00Z")).toBe("26/12/2026")
    })
})
