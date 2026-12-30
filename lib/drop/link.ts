const DROP_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/
const RECIPIENT_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

export interface ParsedDropShareFragment {
    key: string | null
    recipientToken: string | null
}

/**
 * Parse both legacy `#<key>` links and structured
 * `#k=<key>&r=<recipient-token>` recipient links. Keeping bearer material in
 * the fragment prevents it from reaching reverse proxies, request logs, and
 * server-side analytics while still letting the browser authorize explicitly.
 */
export function parseDropShareFragment(fragment: string): ParsedDropShareFragment {
    const value = fragment.startsWith("#") ? fragment.slice(1) : fragment
    if (!value) return { key: null, recipientToken: null }

    if (DROP_KEY_PATTERN.test(value)) {
        return { key: value, recipientToken: null }
    }

    const params = new URLSearchParams(value)
    const key = params.get("k")
    const recipientToken = params.get("r")

    return {
        key: key && DROP_KEY_PATTERN.test(key) ? key : null,
        recipientToken: recipientToken && RECIPIENT_TOKEN_PATTERN.test(recipientToken) ? recipientToken : null,
    }
}

/**
 * Read what a recipient pastes into the key prompt: a full share link, the part
 * after its `#`, or the bare key.
 */
export function parseDropKeyInput(input: string): ParsedDropShareFragment {
    const trimmed = input.trim()
    return parseDropShareFragment(trimmed.slice(trimmed.lastIndexOf("#") + 1))
}
