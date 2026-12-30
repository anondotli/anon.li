# Dependency policy

How dependencies are added, pinned, overridden, and audited. `package.json`
cannot carry comments, so every non-obvious entry in it is explained here.

## Updates

Dependabot (`.github/dependabot.yml`) opens grouped minor/patch PRs weekly for
production and development dependencies, monthly PRs for GitHub Actions and the
digest-pinned `compose.yml` images. Majors arrive as individual PRs.

Dependency bumps land in their own commits (`Bump <package> to <version>` or a
grouped Dependabot merge) — never mixed into a feature or fix commit, so a
regression can be bisected to either the code or the upgrade.

## Holds

These are excluded from Dependabot until their blocker clears. Revisit each
when the reason below no longer holds.

| Package | Held below | Reason |
|---|---|---|
| `eslint` | 10 | The plugins bundled by `eslint-config-next` (`react`, `import`, `jsx-a11y`) declare peer ranges that end at ESLint 9. |
| `typescript` | 7 | `typescript-eslint` declares a peer range below 6.1. |
| `@better-auth/utils` | the version better-auth pins | `lib/services/two-factor.ts` uses it to encode the 2FA setup key and URI; better-auth verifies the codes with its own copy. The two must agree, so this is pinned to the exact version `better-auth` depends on and moves only with it. `tests/auth/two-factor-setup-key.test.ts` guards the setup-key format. |
| `prisma`, `@prisma/client`, `@prisma/adapter-pg` | 8 | The Prisma 8 CLI is published, but the latest `@prisma/client` is 7.x and better-auth's peer range ends at 7. The three must stay on one major. |
| `@types/node` | next major | The runtime is pinned to Node 24 (`.node-version`, `engines`); type definitions must not describe APIs the runtime lacks. Bump together with the runtime. |

## Overrides

`overrides` force a transitive dependency to a version its dependents' ranges
would not otherwise select. Every entry must be justified here and removed once
the upstream range includes a fixed version. Before deleting one, confirm with a
fresh resolve in a scratch directory: copy `package.json` there without the
override, run `bun install --lockfile-only --ignore-scripts && bun audit`.

| Package | Range | Reason |
|---|---|---|
| `domutils` | `^4.1.2` | Six advisories fixed in 4.1.0. Reached through `html-to-text` > `htmlparser2`, which still selects 3.x. Its output for our emails is identical with 4.x. |
| `effect` | `^3.22.6` | [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw). `@prisma/config` pins 3.20.0 exactly. |
| `mysql2` | `^3.27.0` | [GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9). `prisma` pins 3.24.4 exactly; the driver is never loaded, because the app uses PostgreSQL. |

## Audit

`bun run audit` runs `bun audit` against the lockfile and fails on any advisory.
CI runs it as a separate job so a newly published advisory never masks the
lint, type, test, and build results. There are no ignored advisories; if one
ever has to be ignored (no fixed version exists and the vulnerable path is
unreachable), add `--ignore=<GHSA-id>` to the script **and** a row to this file
stating why the path is unreachable and when to re-check.
