import "client-only"

import { ARGON2_HASH_LENGTH, ARGON2_MEMORY, ARGON2_PARALLELISM, ARGON2_TIME } from "@/lib/constants"

/** Tor Browser's "Safer" level hides WebAssembly from pages. */
export function isWebAssemblyBlocked(): boolean {
    return typeof WebAssembly === "undefined"
}

/**
 * Argon2id with the app's fixed parameters. The plain-JavaScript fallback gives
 * the same key, but took about 28 s in Tor Browser on a 2015 desktop, because
 * "Safer" also turns off the JIT. Show `SlowKeyNotice` while waiting for this.
 */
export async function deriveArgon2id(password: string, salt: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
    if (isWebAssemblyBlocked()) return deriveInWorker(password, salt)

    // Loaded on demand: most visits never turn a password into a key.
    const { argon2id } = await import("hash-wasm")
    const hash = await argon2id({
        password,
        salt,
        memorySize: ARGON2_MEMORY,
        iterations: ARGON2_TIME,
        parallelism: ARGON2_PARALLELISM,
        hashLength: ARGON2_HASH_LENGTH,
        outputType: "binary",
    })
    return new Uint8Array(hash)
}

function deriveInWorker(password: string, salt: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
    return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
        const worker = new Worker(new URL("./argon2id.worker.ts", import.meta.url), { type: "module" })
        worker.onmessage = (event: MessageEvent<Uint8Array<ArrayBuffer>>) => {
            worker.terminate()
            resolve(event.data)
        }
        worker.onerror = () => {
            worker.terminate()
            reject(new Error("Key derivation worker failed"))
        }
        worker.postMessage({ password, salt })
    })
}
