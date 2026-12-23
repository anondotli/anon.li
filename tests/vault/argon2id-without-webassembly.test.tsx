import { render, screen } from "@testing-library/react"
import { argon2id } from "hash-wasm"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SlowKeyNotice } from "@/components/shared/slow-key-notice"
import { deriveArgon2id } from "@/lib/crypto/argon2id.client"
import { cryptoService } from "@/lib/crypto/service.client"

const salt = new Uint8Array(32).map((_, index) => index)
const terminate = vi.fn()

// Runs the real worker module, since jsdom has no Worker.
class InlineWorker {
    onmessage?: (event: { data: unknown }) => void
    onerror?: () => void
    terminate = terminate

    postMessage(data: unknown) {
        void (async () => {
            let listener: ((event: { data: unknown }) => void) | undefined
            vi.stubGlobal("addEventListener", (_type: string, handler: typeof listener) => (listener = handler))
            vi.stubGlobal("postMessage", (result: unknown) => this.onmessage?.({ data: result }))
            vi.resetModules()
            await import("@/lib/crypto/argon2id.worker")
            listener?.({ data })
        })()
    }
}

class BrokenWorker extends InlineWorker {
    override postMessage() {
        queueMicrotask(() => this.onerror?.())
    }
}

function blockWebAssembly(worker: unknown = InlineWorker) {
    vi.stubGlobal("WebAssembly", undefined)
    vi.stubGlobal("Worker", worker)
}

describe("Argon2id without WebAssembly", () => {
    beforeEach(() => terminate.mockClear())
    afterEach(() => vi.unstubAllGlobals())

    it.each(["correct horse battery staple", "pässwörd 🔑", "e\u0301 and \u00e9"])(
        "derives the same key as WebAssembly for %j",
        async (password) => {
            // The parameters every existing vault, drop and form password uses.
            const expected = await argon2id({
                password,
                salt,
                memorySize: 65536,
                iterations: 3,
                parallelism: 1,
                hashLength: 32,
                outputType: "hex",
            })
            const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex")
            expect(hex(await deriveArgon2id(password, salt))).toBe(expected)

            blockWebAssembly()
            expect(hex(await deriveArgon2id(password, salt))).toBe(expected)
            expect(terminate).toHaveBeenCalledOnce()
        },
    )

    it("opens a key that was protected with WebAssembly", async () => {
        const wrapped = await cryptoService.encryptKeyWithPassword("the key", "correct horse")

        blockWebAssembly()
        const open = (password: string) =>
            cryptoService.decryptKeyWithPassword(wrapped.encryptedKey, password, wrapped.salt, wrapped.iv)
        expect(await open("correct horse")).toBe("the key")
        await expect(open("wrong horse")).rejects.toThrow()
    })

    it("fails instead of hanging when the worker can't run", async () => {
        blockWebAssembly(BrokenWorker)
        await expect(deriveArgon2id("correct horse", salt)).rejects.toThrow("Key derivation worker failed")
        expect(terminate).toHaveBeenCalledOnce()
    })

    it("explains the wait only while a slow derivation is running", () => {
        const { rerender } = render(<SlowKeyNotice active />)
        expect(screen.queryByRole("status")).toBeNull()

        blockWebAssembly()
        rerender(<SlowKeyNotice active={false} />)
        expect(screen.queryByRole("status")).toBeNull()
        rerender(<SlowKeyNotice active />)
        expect(screen.getByRole("status").textContent).toMatch(/blocks WebAssembly.*Keep this page open/)
    })
})
