import { describe, expect, it } from "vitest"

import { parseDropKeyInput } from "@/lib/drop/link"

const validKey = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJ1234567"
const recipientToken = "r".repeat(43)

describe("parseDropKeyInput", () => {
    it("accepts a raw drop key", () => {
        expect(parseDropKeyInput(` ${validKey}\n`)).toEqual({ key: validKey, recipientToken: null })
    })

    it("extracts a key from a full share URL", () => {
        expect(parseDropKeyInput(`https://anon.li/d/drop123#${validKey}`).key).toBe(validKey)
    })

    it("extracts a key from pasted text containing a fragment", () => {
        expect(parseDropKeyInput(`anon.li/d/drop123#${validKey}`).key).toBe(validKey)
    })

    it.each([
        ["a personal recipient link", `https://anon.li/d/drop123#k=${validKey}&r=${recipientToken}`],
        ["the fragment of one", `k=${validKey}&r=${recipientToken}`],
    ])("reads the key and the access token from %s", (_name, input) => {
        expect(parseDropKeyInput(input)).toEqual({ key: validKey, recipientToken })
    })

    it("rejects arbitrary passphrases", () => {
        expect(parseDropKeyInput("correct horse battery staple").key).toBeNull()
        expect(parseDropKeyInput("").key).toBeNull()
    })
})
