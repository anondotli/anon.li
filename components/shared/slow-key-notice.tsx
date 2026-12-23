"use client"

import { isWebAssemblyBlocked } from "@/lib/crypto/argon2id.client"

/** Explains the wait while a password becomes a key without WebAssembly. */
export function SlowKeyNotice({ active }: { active: boolean }) {
    if (!active || !isWebAssemblyBlocked()) return null

    return (
        <p role="status" className="text-xs text-muted-foreground">
            Your browser blocks WebAssembly, so we&apos;re using a slower method. This can take a minute or more. Keep
            this page open.
        </p>
    )
}
