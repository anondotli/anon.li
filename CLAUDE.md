# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

anon.li is a privacy product with three offerings, all in one Next.js App Router app:

- **Alias** — anonymous email forwarding (aliases forward to your real inbox; replies go out via SRS so the alias is never exposed). Mail is processed by a separate Haraka mail server (not in this repo) that calls back into this app's API.
- **Drop** — zero-knowledge E2EE file sharing. The browser encrypts with AES-256-GCM before upload; the decryption key lives only in the URL fragment (`#...`) and never reaches the server. Blobs go directly between browser and Cloudflare R2 via presigned URLs.
- **Form** — encrypted form submissions (owner-key encrypted, like Drop).

License is AGPL-3.0.

## Commands

Package manager is **Bun**. Always use `bun` / `bunx`, never npm/pnpm/yarn.

- `bun dev` — dev server at http://localhost:3000
- `bun run build` — runs `prisma generate` then `next build`
- `bun run start` — serve production build
- `bun run lint` — ESLint across the repo (correctness; Prettier owns formatting)
- `bun run typecheck` — Prisma + Next route typegen, then strict `tsc`
- `bun run deadcode` — Knip (unused files, exports, dependencies)
- `bun run audit` — dependency vulnerability audit (CI gate)
- `bun run check` — format check + lint + typecheck + deadcode + audit + test + build (run before a PR)
- `bun run test` — full Vitest suite once
- `bun run test <pattern>` — run matching test files (e.g. `bun run test drop`)
- `bun run test -t "<name>"` — run a single test by name
- `bun run prisma:generate` — regenerate Prisma client after schema edits (`bun install` runs it via `postinstall`)
- `bun run db:migrate:deploy` — apply committed migrations (local setup and production)
- `bun run db:migrate --name <name>` — create + apply a migration after editing `prisma/schema.prisma`; commit it
- `bun run db:push` — throwaway prototyping only: skips migration-only SQL (e.g. the partial unique index `domains_domain_verified_key`) and writes no migration history, so the DB can no longer take `db:migrate:deploy`

> Tests are **Vitest** (`tests/setup.ts`). `*.test.ts` runs in the `node` project, `*.test.tsx` in `jsdom`; a `.ts` test needing browser globals adds a `@vitest-environment jsdom` docblock. Use `bun run test`; bare `bun test` (Bun's runner) is blocked by a `bunfig.toml` preload that exits non-zero.

Local dev needs PostgreSQL, Redis (Upstash REST), and a private R2-compatible bucket; `compose.yml` provides local stand-ins — see `docs/local-development.md`. Copy `.env.example` to `.env`. Drop presigned URLs use `R2_ENDPOINT`, the account S3 API endpoint; never enable public bucket access because it bypasses application download controls.

## Stack

Next.js 16 (App Router) · React 19 + React Compiler (`babel-plugin-react-compiler`) · TypeScript strict · Prisma 7 with the `@prisma/adapter-pg` driver adapter · PostgreSQL · Upstash Redis · Cloudflare R2 (S3-compatible, env vars are `R2_*`) · Tailwind v4 + Radix UI · **better-auth** for auth · Stripe + NOWPayments (crypto) for billing · Resend for email.

Import alias: `@/*` maps to the repo root.

## Architecture: the layers

Requests flow through clearly separated layers — respect them when adding code.

- **`proxy.ts`** (Next.js middleware) — builds CSP per request. App routes (`/dashboard`, `/admin`, `/api`, auth pages) get a **strict nonce-based CSP**; marketing/blog/docs/public pages get a relaxed, cacheable CSP with no nonce so the HTML can be prerendered. The `next-themes` SSR script hash is **pinned** in this file (`NEXT_THEMES_SCRIPT_SHA256`); if you change `<ThemeProvider>` props or bump `next-themes`, the browser reports the new hash to copy in. The `matcher` excludes static assets and `/api/health`.
- **`app/`** — route groups: `(marketing)` (public, static-eligible), `(auth)`, `(dashboard)` (user app), `(admin)` (admin app, 2FA-enforced), `(public)` (e.g. drop/form download pages).
- **`actions/`** — server actions. Wrap every action in the helpers from **`lib/api/safe-action.ts`** (`runSecureAction` for session-only actions, `runScopedAction` for owned resources that may be personal or org-scoped, `runAdminAction` for admin), which handle auth, the 2FA gate, Zod validation, and rate limiting. Don't hand-roll auth in an action.
- **`lib/services/`** — business logic (e.g. `drop.ts`, `alias.ts`, `admin.ts`, `form.ts`). Actions and API routes call into services; services own the DB writes and invariants. Both class-based services and plain-function modules exist by design — don't force-merge them.
- **`lib/data/`** — read-side data access helpers (e.g. `getAuthUserState`, `getAuthApiKeyRecord`).
- **`app/api/v1/`** — the **public REST API**, authenticated by API keys (`ak_...` Bearer tokens). Auth + quota live in `lib/api/auth.ts`. An invalid explicit `ak_` key must 401 — never silently fall back to session auth.
- **`app/api/`** (non-v1) — internal/first-party endpoints: `auth/[...all]` (better-auth handler), `mcp` (MCP server), `vault/*` (E2EE key management), `webhooks/{stripe,nowpayments}`, `cron/*`, `abuse`, `billing`, `crypto`, `user`, `email`, `org/*` (team endpoints, e.g. export), `health` (+ `health/ready`).
- **`config/`** — app configuration; `content/` — MDX blog/docs; `tests/` — broad tests (API route tests are sometimes colocated).

## Auth (better-auth, not NextAuth)

Memory or older notes may say NextAuth — that is outdated. Auth is **better-auth**.

- **`lib/auth/server.ts`** — the `betterAuth({...})` config (better-auth **1.7**) with plugins: `magicLink`, `emailAndPassword` (verification required), `twoFactor` (TOTP), `captcha` (Cloudflare Turnstile — always on; `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both required by `lib/env.ts`; the plugin guards `/sign-in/magic-link`, while `lib/auth/turnstile.ts` covers password-reset and recipient-verification actions, guest Drop creation, Form submit/upload-token, and abuse reports), `organization`, the MCP OAuth stack, and `nextCookies()` — which must stay the **last** plugin so `auth.api.*` calls in server actions persist their Set-Cookie.
- **MCP OAuth** — `mcp()` from `@better-auth/mcp` (built on `@better-auth/oauth-provider`) + `cimd()` (`@better-auth/cimd`, Client ID Metadata Documents) + `jwt()` (signs access tokens; keys in the `jwks` table). Endpoints are `/api/auth/oauth2/{authorize,consent,token,register,revoke}` and `/api/auth/jwks`; the old `/api/auth/mcp/*` paths are aliased. Issuer is the bare origin; access tokens are JWTs bound to the resource `${origin}/api/mcp`. The consent page `/oauth/consent` doubles as the provider's login page and posts the signed `oauth_query` back. Request rewriting (forced `prompt=consent`, scope/`resource` normalization, DCR body normalization, 1.6-client auth shim) lives at the HTTP boundary in `app/api/auth/[...all]/route.ts` + `lib/mcp/oauth-request.ts` — **not** in a before-hook, because the consent endpoint re-dispatches authorize through the hooks. Validation/rate limits for those endpoints, the org-endpoint gate and the 2FA/leave after-hooks live in `lib/auth/hooks.ts`. `/api/mcp` verifies tokens with `requireMcpAuth`, checks the client isn't disabled on every request, and serves 2025-era clients (legacy leg) and MCP 2026-07-28 (`createMcpHandler`, `@modelcontextprotocol/server` v2). Upgrade/rollback runbook: `docs/runbooks/better-auth-1.7.md`.
- **`lib/auth/session.ts`** — `getSession()` returns the app-shaped `AppSession` (adds `isAdmin`, `twoFactorEnabled`, `twoFactorVerified`). React-`cache`d. It is the single session entry point for pages, actions, and routes.
- **Page guards** (`lib/auth/page-guard.ts`): every page under `app/(dashboard)` must start with `const session = await requireWorkspaceSession()`, which also turns away a member without the 2FA their team requires, and every page under `app/(admin)` with `await requireAdminPage()`. Only the account pages listed in the test (settings, team, billing, usage), which such a member needs to enroll or leave, use `requireDashboardSession()`. A layout check does not protect a page: a request can ask for the page's segment alone and skip the layout. `tests/auth/page-guard.test.ts` enforces this.
- **2FA gate**: when `twoFactorEnabled && !twoFactorVerified`, protected actions/routes must reject. Admin routes enforce 2FA. Keep the 2FA check ordered before CSRF where both apply.

## Zero-knowledge vault (`lib/vault/`)

E2EE for user-side secrets — encrypted alias labels/notes and the per-Drop/per-Form owner keys. Client code (`*.client.ts`, `crypto.ts`) encrypts in the browser; server (`server.ts`, `api.ts`, `app/api/vault/*`) only stores ciphertext and wrapped keys. A password reset re-derives the vault key, so the user's **personal** `dropOwnerKey`/`userSecurity` rows are unrecoverable and get deleted — but **org-owned** owner keys (`organizationId` set) are the sole copy sealed to the org vault key and MUST survive. Both the reset hook (`lib/auth/server.ts`) and account deletion (`lib/services/deletion.ts`) enforce this via the shared `purgePersonalVaultKeysOps()` (`lib/vault/personal-purge.ts`), which scopes the owner-key delete to `organizationId: null`.

Note: `lib/crypto/field-encryption.ts` is **server-side** AES-256-GCM at-rest encryption (`enc:` prefix, hex key envs) — distinct from the client-side vault. Don't conflate the two.

## Database

Single `prisma/schema.prisma`, PostgreSQL. Models use camelCase in Prisma but map to snake_case tables via `@@map` (e.g. `Drop` → `drops`, `User` → `users`). When writing raw SQL (`$queryRaw`/`$executeRaw`) use the **mapped table/column names**, not the Prisma model names. Atomic counter/strike updates are intentionally done in raw SQL with WHERE guards (download counts, abuse strikes) — keep them atomic.

## Deployment

Production runs on a Debian VPS (shared with PostgreSQL and the mail server) under systemd, reachable only through a Cloudflare Tunnel: `next start` binds `127.0.0.1:3000`, and `TRUSTED_PROXY_PROVIDER=cloudflare` makes the app trust `cf-connecting-ip` — so never make the app listen publicly. The `deploy` user owns the checkout at `/opt/anonli` and deploys with `bash /opt/anonli/deploy/vps/deploy.sh` (pull, back up, build a fresh copy under `/srv/anonli/releases`, migrate, switch `/srv/anonli/current`, restart, roll back if not ready); the app itself runs as the unprivileged `anonli` user and can write only its `.next` cache. Units are linked from `deploy/vps/` in the checkout, alongside the cron runner and the deploy script (covered by `tests/deploy/vps-config.test.ts`); setup and operations are in `docs/runbooks/vps-deployment.md`.

## Cron

Two systemd timers (`deploy/vps/anonli-cron-*.timer`) schedule `/api/cron/daily` (daily) and `/api/cron/heavy-user-upsell` (weekly) through `deploy/vps/cron.sh`. The daily aggregator fans out to the dedicated `/api/cron/*` routes (domains, billing, cleanup, drip, crypto-recovery, business-snapshot) via internal HTTP calls to `CRON_DISPATCH_ORIGIN` (loopback, set in `anonli.service`; falls back to `NEXT_PUBLIC_APP_URL`) — each job still runs as its own request with its own auth scope (`lib/infra/cron-auth.ts`) and Redis lock (`lib/infra/cron-lock.ts`), so one slow or failed workload cannot block the others. Add new daily workloads to `DAILY_JOBS` in `app/api/cron/daily/route.ts`, not as new timers; dedicated routes stay directly invocable (`systemctl start anonli-cron@<job>.service`) for incident retries. Every schedule runs in UTC. The cleanup route already removes incomplete uploads; do not add a second staging-cleanup schedule.

## Conventions

- TypeScript strict; avoid `any`. Component exports PascalCase; filenames kebab-case (`drop-list.tsx`).
- Keep server-only logic in `lib/` (mark with `server-only`), client modules with `client-only` / `"use client"`.
- `validateCsrf(request)` is synchronous and throws `ForbiddenError`.
- Use `lib/logger.ts` for structured logging, not raw `console.*`.
- Treat changes to crypto, vault, auth, billing, and abuse-reporting as security-sensitive: small patches, explicit tests. Add focused tests for changed behavior in auth/billing/vault/crypto/storage/rate-limit/API-validation paths.
- PRs target `main`; if the schema changes, include the Prisma migration and call it out.
