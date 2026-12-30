import crypto from "crypto"

import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server"
import { NextRequest } from "next/server"
import { describe, expect, it } from "vitest"

import { THEME_INIT_SCRIPT, THEME_INIT_SCRIPT_SHA256 } from "@/lib/ui/theme-init"
import proxy, { config } from "@/proxy"

describe("analytics proxy", () => {
    const send = (path: string) =>
        proxy(
            new NextRequest(`https://anon.li${path}`, {
                method: "POST",
                headers: {
                    cookie: "__Secure-better-auth.session_token=secret",
                    authorization: "Bearer ak_secret",
                    referer: "https://anon.li/d/abc12345",
                    "cf-connecting-ip": "203.0.113.7",
                    "cf-ipcountry": "DE",
                    "cf-iplongitude": "13.4",
                    "true-client-ip": "203.0.113.7",
                    "x-real-ip": "203.0.113.7",
                    "x-forwarded-for": "203.0.113.7",
                    forwarded: "for=203.0.113.7",
                    "content-type": "text/plain",
                },
            }),
        )

    it.each([
        ["/ingest/e/?ip=0&ver=1", "https://eu.i.posthog.com/e/?ip=0&ver=1"],
        ["/ingest/static/lazy.js", "https://eu-assets.i.posthog.com/static/lazy.js"],
        ["/ingest/array/phc_x/config.js", "https://eu-assets.i.posthog.com/array/phc_x/config.js"],
        // The path never picks the host.
        ["/ingest//evil.example/e/", "https://eu.i.posthog.com//evil.example/e/"],
    ])("forwards %s to PostHog", async (path, target) => {
        expect((await send(path)).headers.get("x-middleware-rewrite")).toBe(target)
        expect(unstable_doesMiddlewareMatch({ config, url: `https://anon.li${path}` })).toBe(true)
    })

    // Next.js drops every request header missing from this list.
    it("keeps the session, API keys, the page URL and the visitor's address from PostHog", async () => {
        const forwarded = (await send("/ingest/e/")).headers.get("x-middleware-override-headers")!.split(",")

        expect(forwarded).toEqual(["content-type"])
    })
})

describe("proxy auth guard", () => {
    it("redirects protected routes without a session", async () => {
        const response = await proxy(new NextRequest("http://localhost/dashboard/alias"))

        expect(response.status).toBe(307)
        expect(response.headers.get("location")).toBe("http://localhost/login?callbackUrl=%2Fdashboard%2Falias")
    })

    it("does not echo admin paths into the login redirect", async () => {
        const response = await proxy(new NextRequest("http://localhost/admin/users"))

        expect(response.headers.get("location")).toBe("http://localhost/login")
    })

    it("overwrites a client-supplied x-pathname request header", async () => {
        const response = await proxy(
            new NextRequest("http://localhost/login?x=1", {
                headers: { "x-pathname": "https://evil.example/" },
            }),
        )

        expect(response.headers.get("x-middleware-request-x-pathname")).toBe("/login?x=1")
    })

    it("assigns one request id, forwards it, and replaces a client-supplied one", async () => {
        const response = await proxy(
            new NextRequest("http://localhost/login", { headers: { "x-request-id": "req_0000000000000000" } }),
        )

        const forwarded = response.headers.get("x-middleware-request-x-request-id")
        expect(forwarded).toMatch(/^req_[0-9a-f]{16}$/)
        expect(forwarded).not.toBe("req_0000000000000000")
        expect(response.headers.get("X-Request-Id")).toBe(forwarded)
    })

    it("allows the 2FA page when a pending two-factor cookie exists", async () => {
        const response = await proxy(
            new NextRequest("http://localhost/2fa", {
                headers: {
                    cookie: "better-auth.two_factor=signed-pending-token",
                },
            }),
        )

        expect(response.headers.get("location")).toBeNull()
        expect(response.headers.get("x-request-id")).toBeTruthy()
    })

    it.each(["/alias%5C", "/alias%5c", "/dashboard%5Calias"])(
        "returns 404 for encoded backslash path %s",
        async (path) => {
            const response = await proxy(new NextRequest(`http://localhost${path}`))

            expect(response.status).toBe(404)
            expect(response.headers.get("location")).toBeNull()
        },
    )

    it("allows Turnstile network calls in CSP", async () => {
        const response = await proxy(new NextRequest("http://localhost/login"))
        const csp = response.headers.get("content-security-policy")

        expect(csp).toContain("script-src")
        expect(csp).toContain("frame-src 'self' https://challenges.cloudflare.com")
        expect(csp).toMatch(/connect-src[^;]*https:\/\/challenges\.cloudflare\.com/)
    })

    it("allows public form pages to be framed", async () => {
        const response = await proxy(new NextRequest("http://localhost/f/public-form"))

        expect(response.headers.get("content-security-policy")).toContain("frame-ancestors *")
    })

    it("forbids framing non-public pages", async () => {
        const response = await proxy(new NextRequest("http://localhost/"))

        expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
    })

    it("pins the THEME_INIT_SCRIPT_SHA256 to the actual script content", () => {
        const computed = crypto.createHash("sha256").update(THEME_INIT_SCRIPT).digest("base64")

        expect(computed).toBe(THEME_INIT_SCRIPT_SHA256)
    })

    it("includes the theme-bootstrap script hashes in strict-mode CSP", async () => {
        const response = await proxy(
            new NextRequest("http://localhost/login", {
                headers: { cookie: "better-auth.two_factor=signed-pending-token" },
            }),
        )
        const csp = response.headers.get("content-security-policy") ?? ""
        const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src")) ?? ""

        expect(scriptSrc).toContain(`'sha256-${THEME_INIT_SCRIPT_SHA256}'`)
        expect(scriptSrc).toContain("'sha256-n46vPwSWuMC0W703pBofImv82Z26xo4LXymv0E9caPk='")
        expect(scriptSrc).not.toContain("'unsafe-inline'")
    })

    it("omits the theme-bootstrap hashes from relaxed CSP for marketing pages", async () => {
        const response = await proxy(new NextRequest("http://localhost/"))
        const csp = response.headers.get("content-security-policy") ?? ""
        const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src")) ?? ""

        expect(scriptSrc).not.toContain(`'sha256-${THEME_INIT_SCRIPT_SHA256}'`)
        expect(scriptSrc).toContain("'unsafe-inline'")
    })
})

function scriptSrcOf(response: Response): string {
    const csp = response.headers.get("content-security-policy") ?? ""
    return csp.split(";").find((d) => d.trim().startsWith("script-src")) ?? ""
}

describe("proxy strict CSP for public Drop/Form pages", () => {
    it.each(["/d/abc123", "/f/form123", "/embed/f/form123"])("applies a nonce-based CSP to %s", async (path) => {
        const response = await proxy(new NextRequest(`http://localhost${path}`))
        const scriptSrc = scriptSrcOf(response)
        const nonce = response.headers.get("x-middleware-request-x-nonce")

        expect(nonce).toBeTruthy()
        expect(scriptSrc).toContain(`'nonce-${nonce}'`)
        expect(scriptSrc).toContain("'strict-dynamic'")
        expect(scriptSrc).toContain(`'sha256-${THEME_INIT_SCRIPT_SHA256}'`)
        expect(scriptSrc).not.toContain("'unsafe-inline'")
        // Turnstile must still load on public forms.
        expect(response.headers.get("content-security-policy")).toContain(
            "frame-src 'self' https://challenges.cloudflare.com",
        )
    })

    it("keeps public forms embeddable under the strict policy", async () => {
        const response = await proxy(new NextRequest("http://localhost/f/form123"))

        expect(response.headers.get("content-security-policy")).toContain("frame-ancestors *")
    })

    it("keeps drop pages unframeable", async () => {
        const response = await proxy(new NextRequest("http://localhost/d/abc123"))

        expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
    })

    it.each(["/docs", "/drop", "/faq", "/form", "/features"])(
        "does not treat %s as a strict /d or /f path",
        async (path) => {
            const response = await proxy(new NextRequest(`http://localhost${path}`))

            expect(scriptSrcOf(response)).toContain("'unsafe-inline'")
            expect(response.headers.get("x-middleware-request-x-nonce")).toBeNull()
        },
    )
})

describe("proxy strict CSP for signed-in landing pages", () => {
    it.each(["/email-change?step=complete", "/accept-invitation/inv_123"])("applies a nonce to %s", async (path) => {
        const response = await proxy(new NextRequest(`http://localhost${path}`))
        const nonce = response.headers.get("x-middleware-request-x-nonce")

        expect(nonce).toBeTruthy()
        expect(scriptSrcOf(response)).toContain(`'nonce-${nonce}'`)
        expect(scriptSrcOf(response)).not.toContain("'unsafe-inline'")
        expect(response.headers.get("location")).toBeNull()
    })
})

describe("proxy matcher", () => {
    function matches(path: string) {
        return unstable_doesMiddlewareMatch({ config, url: `http://localhost${path}` })
    }

    it.each([
        "/blog",
        "/blog/introducing-form",
        "/docs",
        "/docs/api/alias",
        "/docs/cli/drop",
        "/cli",
        "/d/abc123",
        "/f/form123",
    ])("runs on page route %s", (path) => {
        expect(matches(path)).toBe(true)
    })

    it.each([
        "/cli/install.sh",
        "/cli/install.ps1",
        "/docs/context7.json",
        "/llms.txt",
        "/canary.json",
        "/robots.txt",
        "/sitemap.xml",
        "/fonts/geist.woff2",
        "/_next/static/chunks/main.js",
        "/api/health",
    ])("skips static file %s", (path) => {
        expect(matches(path)).toBe(false)
    })

    it("applies CSP, request id, Vary and ?ref= capture to blog and docs pages", async () => {
        for (const path of ["/blog/introducing-form?ref=ABCDEF12", "/docs/api/alias?ref=ABCDEF12"]) {
            const response = await proxy(new NextRequest(`http://localhost${path}`))

            expect(response.headers.get("content-security-policy")).toContain("script-src")
            expect(response.headers.get("x-request-id")).toBeTruthy()
            expect(response.headers.get("vary")).toContain("Accept")
            expect(response.cookies.get("anonli_ref")?.value).toBe("ABCDEF12")
        }
    })
})

describe("proxy API CORS", () => {
    function preflight(path: string, origin: string) {
        return proxy(
            new NextRequest(`http://localhost${path}`, {
                method: "OPTIONS",
                headers: {
                    Origin: origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "authorization,content-type",
                },
            }),
        )
    }

    it("lets Bitwarden's web vault preflight the addy.io-compatible alias endpoint", async () => {
        const response = await preflight("/api/v1/aliases", "https://vault.bitwarden.com")

        expect(response.status).toBe(204)
        expect(response.headers.get("access-control-allow-origin")).toBe("*")
        expect(response.headers.get("access-control-allow-methods")).toContain("POST")
        expect(response.headers.get("access-control-allow-headers")).toContain("Authorization")
        expect(response.headers.get("access-control-allow-credentials")).toBeNull()
    })

    it("keeps other API routes same-origin only", async () => {
        const response = await preflight("/api/v1/alias", "https://vault.bitwarden.com")

        expect(response.headers.get("access-control-allow-origin")).toBeNull()
    })
})

describe("proxy markdown rewrite marker", () => {
    it("marks negotiated markdown rewrites for the converter route", async () => {
        const response = await proxy(
            new NextRequest("http://localhost/blog/introducing-form", {
                headers: { Accept: "text/markdown" },
            }),
        )

        expect(response.headers.get("x-middleware-rewrite")).toBe(
            "http://localhost/__markdown?target=%2Fblog%2Fintroducing-form",
        )
        expect(response.headers.get("x-middleware-request-x-markdown-rewrite")).toBe("1")
    })

    it("strips a client-supplied rewrite marker", async () => {
        const response = await proxy(
            new NextRequest("http://localhost/__markdown?target=%2Fdocs", {
                headers: { "x-markdown-rewrite": "1" },
            }),
        )

        expect(response.headers.get("x-middleware-rewrite")).toBeNull()
        expect(response.headers.get("x-middleware-request-x-markdown-rewrite")).toBeNull()
    })
})
