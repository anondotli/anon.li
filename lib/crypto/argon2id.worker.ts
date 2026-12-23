import { argon2id } from "@noble/hashes/argon2.js"

import { ARGON2_HASH_LENGTH, ARGON2_MEMORY, ARGON2_PARALLELISM, ARGON2_TIME } from "@/lib/constants"

// Runs off the main thread so the page stays responsive; see argon2id.client.ts.
addEventListener("message", (event: MessageEvent<{ password: string; salt: Uint8Array }>) => {
    const { password, salt } = event.data
    postMessage(
        argon2id(password, salt, {
            m: ARGON2_MEMORY,
            t: ARGON2_TIME,
            p: ARGON2_PARALLELISM,
            dkLen: ARGON2_HASH_LENGTH,
        }),
    )
})
