/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest"

import { cryptoService } from "@/lib/crypto/service.client"
import { WebAssemblyBlockedError } from "@/lib/crypto/webassembly"
import { arrayBufferToBase64Url, deriveAuthSecret, derivePasswordKEK, generateSalt } from "@/lib/vault/crypto"

// Tor Browser's "Safer" level leaves pages without a WebAssembly global.
describe("password keys with WebAssembly blocked", () => {
    afterEach(() => vi.unstubAllGlobals())

    it("fails with an error that tells the user what to do", async () => {
        vi.stubGlobal("WebAssembly", undefined)
        const salt = arrayBufferToBase64Url(generateSalt())

        for (const attempt of [
            () => deriveAuthSecret("correct horse", salt),
            () => derivePasswordKEK("correct horse", salt),
            () => cryptoService.encryptKeyWithPassword("key", "correct horse"),
            () => cryptoService.decryptKeyWithPassword("key", "correct horse", salt, "iv"),
        ]) {
            const error = await attempt().catch((reason: unknown) => reason)
            expect(error).toBeInstanceOf(WebAssemblyBlockedError)
            expect((error as Error).message).toMatch(/blocking WebAssembly.*Tor Browser.*Standard/)
        }
    })
})
