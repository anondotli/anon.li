import { describe, expect, it } from "vitest"

import { safeUploadMimeType } from "@/lib/drop/mime"
import { dropFileFields } from "@/lib/validations/drop"

describe("safeUploadMimeType", () => {
    it.each(["image/png", "application/vnd.oasis.opendocument.text", "image/svg+xml"])("keeps %s", (type) => {
        expect(safeUploadMimeType({ type })).toBe(type)
    })

    it.each([
        "",
        "text/html",
        "TEXT/HTML",
        "text/javascript",
        "application/javascript",
        "application/x-javascript",
        "application/xhtml+xml",
        "text/plain;charset=utf-8",
        "not a type",
    ])("declares %j as a generic binary, which the server accepts", (type) => {
        expect(safeUploadMimeType({ type })).toBe("application/octet-stream")
        expect(dropFileFields.mimeType.safeParse(type).success).toBe(false)
        expect(dropFileFields.mimeType.safeParse("application/octet-stream").success).toBe(true)
    })
})
