import { describe, expect, it } from "vitest"

import { isFile, mimeAllowed } from "@/lib/form/file-types"

describe("mimeAllowed", () => {
    it("accepts everything when the field has no accepted types", () => {
        expect(mimeAllowed("application/zip")).toBe(true)
        expect(mimeAllowed("application/zip", [])).toBe(true)
    })

    it("matches exact types and type/* patterns, ignoring case and spaces", () => {
        const accepted = [" Image/* ", "application/pdf"]
        expect(mimeAllowed("image/PNG", accepted)).toBe(true)
        expect(mimeAllowed("application/pdf", accepted)).toBe(true)
        expect(mimeAllowed("application/pdfx", accepted)).toBe(false)
        expect(mimeAllowed("imagery/png", accepted)).toBe(false)
        expect(mimeAllowed("text/plain", ["", "  "])).toBe(false)
    })
})

describe("isFile", () => {
    it("recognises only File objects", () => {
        expect(isFile(new File(["x"], "x.txt"))).toBe(true)
        expect(isFile(new Blob(["x"]))).toBe(false)
        expect(isFile({ name: "x.txt", size: 1 })).toBe(false)
    })
})
