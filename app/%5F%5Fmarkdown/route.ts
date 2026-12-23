import {
    appendVaryHeader,
    buildMarkdownFetchHeaders,
    isMarkdownInternalPath,
    MARKDOWN_REWRITE_HEADER,
} from "@/lib/content/markdown-negotiation"
import { renderMarkdownDocument } from "@/lib/content/markdown-render"
import { publicEnv } from "@/lib/public-env"

// Served at /__markdown (the %5F escape keeps Next from treating the folder as
// a private `_` folder). Only reached via the proxy's Accept-based rewrite.
export const dynamic = "force-dynamic"

// The page's public URL, which is both fetched and used to resolve its links.
// `request.url` can't provide it when self-hosted: its origin is the address the
// server listens on with the visitor's scheme (https://localhost:3000), and
// after a rewrite it is still the original URL, without `target`. The proxy
// passes the path in `x-pathname`, which it always overwrites.
function resolveTarget(request: Request): URL | null {
    const target =
        request.headers.get(MARKDOWN_REWRITE_HEADER) === "1"
            ? request.headers.get("x-pathname")
            : new URL(request.url).searchParams.get("target")
    if (!target || !target.startsWith("/") || target.startsWith("//")) return null

    const appOrigin = new URL(publicEnv.NEXT_PUBLIC_APP_URL).origin
    let targetUrl: URL
    try {
        targetUrl = new URL(target, appOrigin)
    } catch {
        return null
    }

    // `/\host` and similar parse to a different origin; only our own pages may
    // be converted, and never the converter itself.
    if (targetUrl.origin !== appOrigin) return null
    if (isMarkdownInternalPath(targetUrl.pathname)) return null

    return targetUrl
}

export async function GET(request: Request) {
    const responseHeaders = new Headers()
    appendVaryHeader(responseHeaders, "Accept")
    // Direct hits on the internal path must never be indexed; the negotiated
    // markdown served at the public URL (marked by the proxy) is unaffected.
    if (request.headers.get(MARKDOWN_REWRITE_HEADER) !== "1") {
        responseHeaders.set("X-Robots-Tag", "noindex, nofollow")
    }

    const targetUrl = resolveTarget(request)
    if (!targetUrl) {
        responseHeaders.set("Content-Type", "text/plain; charset=utf-8")

        return new Response("Missing or invalid markdown target.", {
            status: 400,
            headers: responseHeaders,
        })
    }

    const htmlResponse = await fetch(targetUrl, {
        headers: buildMarkdownFetchHeaders(request.headers),
    })

    const htmlContentType = htmlResponse.headers.get("content-type") ?? ""

    const cacheControl = htmlResponse.headers.get("cache-control")
    if (cacheControl) {
        responseHeaders.set("Cache-Control", cacheControl)
    }

    if (!htmlContentType.includes("text/html")) {
        responseHeaders.set("Content-Type", "text/plain; charset=utf-8")

        return new Response("Markdown negotiation is only available for HTML responses.", {
            status: 406,
            headers: responseHeaders,
        })
    }

    const html = await htmlResponse.text()
    const { markdown, tokens } = renderMarkdownDocument(html, targetUrl.toString())

    responseHeaders.set("Content-Type", "text/markdown; charset=utf-8")
    responseHeaders.set("x-markdown-tokens", String(tokens))

    return new Response(markdown, {
        status: htmlResponse.status,
        headers: responseHeaders,
    })
}
