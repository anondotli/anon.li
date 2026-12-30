import crypto from "crypto"

import { getSessionCookie } from "better-auth/cookies"
import { NextResponse, type NextRequest } from "next/server"

import { generateRequestId, REQUEST_ID_HEADER } from "@/lib/api/request-id"
import {
    appendVaryHeader,
    createMarkdownRewriteUrl,
    MARKDOWN_REWRITE_HEADER,
    shouldRewriteToMarkdown,
} from "@/lib/content/markdown-negotiation"
import { env } from "@/lib/env"
import { publicEnv } from "@/lib/public-env"
import { THEME_INIT_SCRIPT_SHA256 } from "@/lib/ui/theme-init"

const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com"
const TWO_FACTOR_COOKIE_NAMES = ["better-auth.two_factor", "__Secure-better-auth.two_factor"] as const

// SHA-256 of next-themes' SSR-injected <script>, pinned for strict-mode CSP.
// Content is derived from the props passed to <ThemeProvider> in app/layout.tsx
// plus next-themes' internal helper. If either the version or those props
// change, the browser will report the new expected hash in a CSP error — copy
// it here. Currently tied to next-themes ^0.4.6 with attribute="class",
// defaultTheme="system", enableSystem, disableTransitionOnChange.
const NEXT_THEMES_SCRIPT_SHA256 = "n46vPwSWuMC0W703pBofImv82Z26xo4LXymv0E9caPk="

// Paths that render per-request and need a strict nonce-based CSP.
// Everything else (marketing, blog, docs) is treated as static-eligible and
// receives a relaxed-but-scoped CSP without nonce so the HTML can be prerendered
// and served from Next's own cache. (Cloudflare does not cache HTML without a
// cache rule, so these pages still reach the origin.)
// The public Drop (/d) and Form (/f, /embed/f) pages handle key material held
// in the URL fragment, so they get the strict policy too. They already render
// per request (route group app/(public) is force-dynamic), so a per-request
// nonce costs nothing; /f stays embeddable via frame-ancestors below.
const STRICT_CSP_PATH_PREFIXES = [
    "/api",
    "/dashboard",
    "/admin",
    "/login",
    "/register",
    "/reset",
    "/setup",
    "/2fa",
    "/verify-recipient",
    "/email-change",
    "/accept-invitation",
    "/oauth",
    "/d",
    "/f",
    "/embed/f",
] as const

function pathNeedsStrictCsp(pathname: string): boolean {
    return STRICT_CSP_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

function extractOrigin(url: string | undefined): string | null {
    if (!url) return null

    try {
        return new URL(url).origin
    } catch {
        return null
    }
}

function buildCsp(nonce: string | null, allowEmbed: boolean, strict: boolean) {
    const isDev = process.env.NODE_ENV === "development"
    const r2DirectOrigin = extractOrigin(env.R2_ENDPOINT)

    // Strict mode: nonce + 'strict-dynamic' for dynamic auth/dashboard/admin
    // routes where session-aware HTML is rendered per request. The two
    // theme-bootstrap inline scripts in app/layout.tsx (anti-FOUC + next-themes)
    // are pinned by SHA-256 hash so they survive without a nonce attribute —
    // adding a nonce there would force the whole shared layout dynamic.
    // Relaxed mode: 'unsafe-inline' for static-eligible marketing/public pages
    // so the HTML can be prerendered (a per-request nonce would force dynamic
    // rendering on every request). A hash cannot coexist with 'unsafe-inline'
    // — once any hash is in script-src, browsers ignore 'unsafe-inline' and
    // block Next.js's own framework inline scripts (e.g. __next_f.push).
    // Dev mode: nonce/strict-dynamic are disabled (HMR/Turbopack inject many
    // inline scripts), so dev relies on 'unsafe-inline' even on strict paths —
    // the theme hashes must therefore be omitted in dev too, or they'd silently
    // disable 'unsafe-inline' and break the dev bootstrap.
    const scriptSrc = [
        "'self'",
        isDev ? null : strict && nonce ? `'nonce-${nonce}'` : null,
        isDev ? null : strict ? "'strict-dynamic'" : null,
        !isDev && strict ? `'sha256-${THEME_INIT_SCRIPT_SHA256}'` : null,
        !isDev && strict ? `'sha256-${NEXT_THEMES_SCRIPT_SHA256}'` : null,
        isDev || !strict ? "'unsafe-inline'" : null,
        isDev ? "'unsafe-eval'" : null,
        "'wasm-unsafe-eval'",
        TURNSTILE_ORIGIN,
    ]
        .filter((value): value is string => Boolean(value))
        .join(" ")

    // PostHog ingestion is first-party (see proxyAnalytics), so analytics needs no
    // external script-src/connect-src origin — 'self' covers it, and posthog-js is
    // bundled (not a remote script).
    const connectSrc = ["'self'", TURNSTILE_ORIGIN, r2DirectOrigin]
        .filter((value): value is string => Boolean(value))
        .join(" ")

    // Forms can be embedded from pages served by this app (for example, an
    // internal preview) as well as loading a Turnstile challenge iframe.
    const frameSrc = ["'self'", TURNSTILE_ORIGIN].join(" ")
    const frameAncestors = allowEmbed ? "*" : "'none'"

    return [
        "default-src 'self'",
        `script-src ${scriptSrc}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob: https://*.googleusercontent.com https://avatars.githubusercontent.com https://www.google.com https://*.gstatic.com",
        "media-src 'self' blob:",
        "font-src 'self' data:",
        `connect-src ${connectSrc}`,
        `frame-src ${frameSrc}`,
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        `frame-ancestors ${frameAncestors}`,
        "upgrade-insecure-requests",
    ].join("; ")
}

// Public form pages are intentionally embeddable from any origin.
function isEmbeddablePath(pathname: string): boolean {
    return pathname === "/f" || pathname.startsWith("/f/") || pathname.startsWith("/embed/f/")
}

function hasPendingTwoFactorCookie(req: NextRequest) {
    return TWO_FACTOR_COOKIE_NAMES.some((name) => Boolean(req.cookies.get(name)?.value))
}

// An encoded backslash (`%5C`) never names a real route. Answer 404 here before
// the request reaches the router.
const ENCODED_BACKSLASH = /%5c/i

const ANALYTICS_PATH_PREFIX = "/ingest/"

// Credentials, the page URL (it can name a private page) and the visitor's
// address and location, which Cloudflare adds as cf-* headers.
const NOT_FOR_ANALYTICS = /^(?:cookie|authorization|referer|forwarded|x-forwarded-for|x-real-ip|true-client-ip|cf-.*)$/

// Reverse-proxy PostHog (EU) so analytics ingestion is first-party; posthog-js
// points api_host at /ingest. The browser attaches our cookies to these
// same-origin requests, so forwarding them unchanged (as a next.config rewrite
// does) would hand the session token to a third party.
function proxyAnalytics(req: NextRequest) {
    const path = req.nextUrl.pathname.slice(ANALYTICS_PATH_PREFIX.length)
    const isAsset = path.startsWith("static/") || path.startsWith("array/")
    const target = new URL(isAsset ? "https://eu-assets.i.posthog.com" : "https://eu.i.posthog.com")
    target.pathname = `/${path}`
    target.search = req.nextUrl.search

    const headers = new Headers(req.headers)
    for (const name of [...headers.keys()]) if (NOT_FOR_ANALYTICS.test(name)) headers.delete(name)

    return NextResponse.rewrite(target, { request: { headers } })
}

// addy.io-compatible alias endpoint used by Bitwarden's username generator.
const BITWARDEN_ALIAS_PATH = "/api/v1/aliases"

export default async function proxy(req: NextRequest) {
    const { nextUrl } = req
    const pathname = nextUrl.pathname

    if (ENCODED_BACKSLASH.test(pathname)) {
        return new NextResponse("Not Found", { status: 404 })
    }

    if (pathname.startsWith(ANALYTICS_PATH_PREFIX)) {
        return proxyAnalytics(req)
    }

    // One id per request, forwarded to route handlers and their logs; a
    // client-supplied x-request-id is always replaced.
    const requestId = generateRequestId()

    const needsAuth = pathname.startsWith("/dashboard") || pathname.startsWith("/admin") || pathname === "/2fa"

    // Better Auth removes the normal session cookie while 2FA is pending.
    // The 2FA page/action validates the signed temporary cookie.
    const canAccessPendingTwoFactor = pathname === "/2fa" && hasPendingTwoFactorCookie(req)
    if (needsAuth && !getSessionCookie(req) && !canAccessPendingTwoFactor) {
        const loginUrl = new URL("/login", nextUrl)
        // Resume dashboard deep links after sign-in (sanitized again by /login).
        // Admin paths are deliberately not echoed back.
        if (pathname.startsWith("/dashboard")) {
            loginUrl.searchParams.set("callbackUrl", `${pathname}${nextUrl.search}`)
        }
        return NextResponse.redirect(loginUrl)
    }

    const strictCsp = pathNeedsStrictCsp(pathname)
    // Only generate a nonce when the route renders dynamically. Static-eligible
    // marketing pages would have to render per-request to embed a unique nonce,
    // which defeats prerendering.
    const nonce = strictCsp ? crypto.randomBytes(16).toString("base64") : null
    const allowEmbed = isEmbeddablePath(pathname)
    const csp = buildCsp(nonce, allowEmbed, strictCsp)
    const requestHeaders = new Headers(req.headers)
    if (nonce) {
        requestHeaders.set("x-nonce", nonce)
    }
    requestHeaders.set("Content-Security-Policy", csp)
    // Server layouts can't see the request path; expose it so auth redirects can
    // carry the destination through /login and /2fa. Always overwritten here, so a
    // client-supplied value never survives (and consumers still sanitize it).
    requestHeaders.set("x-pathname", `${pathname}${req.nextUrl.search}`)
    requestHeaders.set(REQUEST_ID_HEADER, requestId)
    // Only the proxy may mark a request as a negotiated markdown rewrite.
    requestHeaders.delete(MARKDOWN_REWRITE_HEADER)

    if (shouldRewriteToMarkdown(req)) {
        requestHeaders.set(MARKDOWN_REWRITE_HEADER, "1")
        const response = NextResponse.rewrite(createMarkdownRewriteUrl(req), {
            request: {
                headers: requestHeaders,
            },
        })

        response.headers.set("X-Request-Id", requestId)
        appendVaryHeader(response.headers, "Accept")

        return response
    }

    const response = NextResponse.next({
        request: {
            headers: requestHeaders,
        },
    })

    // Attach request ID for downstream logging and client debugging
    response.headers.set("X-Request-Id", requestId)
    response.headers.set("Content-Security-Policy", csp)
    appendVaryHeader(response.headers, "Accept")

    // Capture referral intent (?ref=CODE) as a first-touch cookie. It is consumed
    // server-side once the referred user has verified + signed in. Validation is
    // inlined to keep middleware free of server-only (Prisma) imports.
    const refParam = nextUrl.searchParams.get("ref")
    if (refParam && !req.cookies.get("anonli_ref")) {
        const cleaned = refParam
            .replace(/[^a-zA-Z0-9]/g, "")
            .toUpperCase()
            .slice(0, 16)
        if (cleaned.length >= 6) {
            response.cookies.set("anonli_ref", cleaned, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: "lax",
                maxAge: 60 * 60 * 24 * 30,
                path: "/",
            })
        }
    }

    // CORS for API routes
    if (pathname.startsWith("/api/")) {
        const origin = req.headers.get("origin")
        const appUrl = publicEnv.NEXT_PUBLIC_APP_URL

        if (pathname === BITWARDEN_ALIAS_PATH) {
            // Bitwarden's web vault and desktop app call this cross-origin. It
            // accepts only API keys (never cookies), so any origin may call it:
            // the key is the credential, and `*` never permits credentials.
            response.headers.set("Access-Control-Allow-Origin", "*")
            response.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS")
            response.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept")
            response.headers.set("Access-Control-Max-Age", "86400")
        } else if (origin && appUrl && origin === new URL(appUrl).origin) {
            response.headers.set("Access-Control-Allow-Origin", origin)
            response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
            response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization")
            response.headers.set("Access-Control-Max-Age", "86400")
        }

        // Handle preflight. The MCP endpoint is excluded: MCP clients always
        // preflight from the agent app's own origin (never anon.li's), and the
        // route owns a protocol-correct preflight with the headers MCP needs
        // (MCP-Protocol-Version, MCP-Session-Id) plus an exposed
        // WWW-Authenticate. Returning here would answer with no
        // Access-Control-Allow-Origin at all and break OAuth discovery.
        if (req.method === "OPTIONS" && !pathname.startsWith("/api/mcp")) {
            return new NextResponse(null, {
                status: 204,
                headers: response.headers,
            })
        }
    }

    return response
}

// Skip middleware on Next internals, /public static files, .well-known/*, and
// /api/health. These don't need CSP/nonce/CORS handling, and skipping them
// avoids a per-request nonce, request id and CSP build that previously
// ran on every uptime probe, sitemap fetch, robots fetch, and asset request.
// Under /cli and /docs only the concrete static files in public/ are skipped —
// the /blog, /docs and /cli pages themselves must still get CSP, X-Request-Id,
// Vary, markdown negotiation and ?ref= capture.
export const config = {
    matcher: [
        "/((?!_next/static|_next/image|_next/data|favicon\\.ico|favicon-\\d+x\\d+\\.png|apple-touch-icon\\.png|icon-\\d+\\.png|og-image\\.png|noise\\.svg|(?:black|white)-square\\.svg|site\\.webmanifest|canary\\.json|robots\\.txt|llms\\.txt|sitemap\\.xml|sitemap-\\d+\\.xml|fonts/.*|videos/.*|cli/install\\.(?:sh|ps1)|docs/context7\\.json|\\.well-known/.*|api/health).*)",
    ],
}
