# Repository Guidelines

## Project Structure & Module Organization

This is a Bun-managed Next.js App Router project. Route groups, pages, layouts, and API handlers live in `app/`; shared UI is in `components/`, with domain folders such as `components/drop`, `components/alias`, `components/admin`, and `components/ui`. Server actions are in `actions/`, business logic and integrations are in `lib/`, and app configuration lives in `config/`. Prisma schema and migrations are in `prisma/`. MDX docs and blog content are under `content/`, public assets under `public/`, and tests under `tests/`.

## Build, Test, and Development Commands

Use Bun for dependencies and scripts.

- `bun install` installs dependencies from `bun.lock`.
- `bun dev` starts the local Next.js dev server at `http://localhost:3000`.
- `bun run build` runs `prisma generate` and creates a production build.
- `bun run start` serves the production build.
- `bun run lint` runs ESLint across the repository.
- `bun run typecheck` generates route/Prisma types and runs strict TypeScript checks.
- `bun run deadcode` checks for unused files, dependencies, and exports with Knip.
- `bun run test` runs the Vitest suite once.
- `bun run check` runs every local quality gate, including a production build.
- `bun run db:migrate:deploy` applies the committed migrations (local setup and production); `bun run db:migrate --name <name>` creates a migration after a schema edit. `bun run prisma:generate` refreshes the Prisma client (`bun install` runs it too).
- Avoid `bun run db:push` except on a throwaway database: it skips migration-only SQL such as the partial unique index `domains_domain_verified_key` and leaves no migration history.
- `docker compose up -d` starts local PostgreSQL, MinIO (R2), and a Redis REST endpoint; see `docs/local-development.md`.

## Coding Style & Naming Conventions

Write TypeScript with strict types; avoid `any`. Use the `@/` path alias for repository-root imports when useful. Component exports use PascalCase; filenames generally follow nearby kebab-case patterns such as `login-form.tsx` or `drop-list.tsx`. Keep server-only logic in `lib/`, route handlers in `app/api`, and client components/actions separated by existing Next.js conventions. Prettier owns formatting; ESLint checks correctness.

## Testing Guidelines

Tests run on Vitest (`bun run test`; bare `bun test` is blocked) with setup from `tests/setup.ts`. `*.test.ts` runs in Node and `*.test.tsx` in jsdom; a `.ts` test that needs browser globals adds a `@vitest-environment jsdom` docblock. Name tests `*.test.ts` or `*.test.tsx` and place broad tests in `tests/`; colocated route tests are also used for API handlers. Add focused coverage for changed behavior, especially authentication, billing, vault, crypto, storage, rate limiting, and API validation paths. Run `bun run check` before submitting changes.

## Commit & Pull Request Guidelines

Recent commits use concise, imperative summaries with a capitalized verb, such as `Fix 2FA bug...` or `Make random aliases...`. Keep commits scoped and mention user-visible behavior when relevant. Pull requests should target `main`, describe the change, list tests run, link issues, and include screenshots for UI changes. If the database changes, include the Prisma migration and call it out.

## Security & Configuration Tips

Copy `.env.example` to `.env` for local setup, but never commit secrets. Local development requires PostgreSQL and Redis, and Drop storage depends on Cloudflare R2 configuration. Treat encryption, vault, auth, and abuse-reporting changes as security-sensitive; prefer small patches with explicit tests.

Pages guard themselves (`lib/auth/page-guard.ts`): every page under `app/(dashboard)` must start with `const session = await requireWorkspaceSession()`, which also turns away a member without the 2FA their team requires, and every page under `app/(admin)` with `await requireAdminPage()`. Only the account pages listed in `tests/auth/page-guard.test.ts` (settings, team, billing, usage), which such a member needs to enroll or leave, use `requireDashboardSession()`. A layout check does not protect a page: a request can ask for the page's segment alone and skip the layout.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
