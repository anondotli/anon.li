import "client-only"

import { readApiData } from "@/lib/api/client"

interface AuthorizedDropFileOptions {
    recipientToken?: string | null
    preview?: boolean
    signal?: AbortSignal
}

/**
 * Authorize against anon.li first, then fetch R2 in a clean request. Keeping
 * those as two requests prevents the recipient access token from following a
 * cross-origin redirect into storage-provider headers/logs.
 */
export async function fetchAuthorizedDropFile(
    dropId: string,
    fileId: string,
    options: AuthorizedDropFileOptions = {},
): Promise<Response> {
    const query = options.preview ? "?preview=1" : ""
    const authorization = await fetch(`/api/v1/drop/${dropId}/file/${fileId}${query}`, {
        headers: {
            Accept: "application/json",
            ...(options.recipientToken ? { "X-Drop-Recipient": options.recipientToken } : {}),
        },
        credentials: "same-origin",
        redirect: "error",
        signal: options.signal,
    })

    const data = await readApiData(authorization, "Failed to download file")
    const url = data && typeof data === "object" ? (data as { url?: unknown }).url : null
    if (typeof url !== "string" || !/^https:\/\//i.test(url)) {
        throw new Error("Invalid download authorization response")
    }

    return fetch(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: options.signal,
    })
}
