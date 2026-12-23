/**
 * The browser has WebAssembly turned off, so a password can't be turned into a
 * key (Argon2id runs in WebAssembly). Tor Browser does this at its "Safer" and
 * "Safest" security levels. The message is written for the person using the app.
 */
export class WebAssemblyBlockedError extends Error {
    constructor() {
        super(
            "Your browser is blocking WebAssembly, which we need to turn your password into an encryption key. " +
                "In Tor Browser, set the security level to Standard, then try again.",
        )
        this.name = "WebAssemblyBlockedError"
    }
}

/** Call before Argon2id, whose own error for this means nothing to users. */
export function assertWebAssembly(): void {
    if (typeof WebAssembly === "undefined") throw new WebAssemblyBlockedError()
}
