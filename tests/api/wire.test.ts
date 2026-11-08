import { describe, expect, it } from "vitest"
import { z } from "zod"

import { camelKeys, snakeKeys } from "@/lib/api/wire"

describe("wire key casing", () => {
    it("derives a snake_case wire schema from camelCase validators and maps the result back", () => {
        const fields = { encryptedName: z.string(), mimeType: z.string(), s3UploadId: z.string() }
        const wire = z.object(snakeKeys(fields)).strict().transform(camelKeys)

        expect(Object.keys(snakeKeys(fields))).toEqual(["encrypted_name", "mime_type", "s3_upload_id"])
        expect(wire.parse({ encrypted_name: "n", mime_type: "text/plain", s3_upload_id: "u" })).toEqual({
            encryptedName: "n",
            mimeType: "text/plain",
            s3UploadId: "u",
        })
        expect(wire.safeParse({ encryptedName: "n", mimeType: "text/plain", s3UploadId: "u" }).success).toBe(false)
    })
})
