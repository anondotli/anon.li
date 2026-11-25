import type { NextConfig } from "next"

import { HOMEPAGE_LINK_HEADER } from "./config/agent-discovery"

const securityHeaders = [
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin-allow-popups",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()",
  },
  {
    key: "X-Permitted-Cross-Domain-Policies",
    value: "none",
  },
]

// X-Frame-Options DENY blocks iframe embedding. Public form pages (/f/*) need
// to be embeddable from any origin, so this header is applied only to non-form
// paths. For /f/*, clickjacking protection is instead enforced by the CSP
// `frame-ancestors` directive set in proxy.ts.
const xFrameOptionsHeader = {
  key: "X-Frame-Options",
  value: "DENY",
}

// VPS deploys (deploy/vps/deploy.sh) set VPS_BUILD=1. On that small host,
// shared with PostgreSQL and the mail server, the type check adds minutes and a
// large heap (`bun run typecheck` gates changes beforehand), and every release
// builds in a fresh directory, so Turbopack's build cache is never reused.
const isVpsBuild = process.env.VPS_BUILD === "1"

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactCompiler: true,
  typescript: {
    ignoreBuildErrors: isVpsBuild,
  },
  // The OG image routes (app/(public)/{d,f}/[id]/{opengraph,twitter}-image.tsx)
  // read brand fonts from assets/og via fs at request time. @vercel/nft doesn't
  // reliably trace process.cwd()-relative reads, so include them explicitly to
  // guarantee the fonts ship in the serverless bundle. Bracket-free keys avoid
  // picomatch treating the [id] segment as a character class.
  outputFileTracingIncludes: {
    "/d/**": ["./assets/og/**"],
    "/f/**": ["./assets/og/**"],
    // /warrant-canary revalidates (ISR) and re-reads public/canary.json at
    // runtime to recompute staleness; ship the file with the function.
    "/warrant-canary": ["./public/canary.json", "./public/canary.json.sig"],
  },
  // Reverse-proxy PostHog (EU) so analytics ingestion is first-party and
  // ad-blocker resistant; posthog-js points api_host at /ingest. Static/array
  // asset rewrites must precede the catch-all. Trailing-slash redirects break
  // PostHog API requests, so they are disabled.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      { source: "/ingest/static/:path*", destination: "https://eu-assets.i.posthog.com/static/:path*" },
      { source: "/ingest/array/:path*", destination: "https://eu-assets.i.posthog.com/array/:path*" },
      { source: "/ingest/:path*", destination: "https://eu.i.posthog.com/:path*" },
    ]
  },
  experimental: {
    optimizePackageImports: [
      "@radix-ui/react-navigation-menu",
      "@radix-ui/react-dialog",
      "@radix-ui/react-dropdown-menu",
    ],
    turbopackFileSystemCacheForBuild: !isVpsBuild,
  },
  async headers() {
    return [
      {
        source: "/",
        headers: [
          {
            key: "Link",
            value: HOMEPAGE_LINK_HEADER,
          },
        ],
      },
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        // Apply X-Frame-Options DENY to every path except the public form
        // routes, which are intentionally embeddable from any origin.
        source: "/:path((?!f(?:$|/)|embed/f).*)",
        headers: [xFrameOptionsHeader],
      },
    ]
  },
}

export default nextConfig
