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
| `@better-auth/utils` | 0.5 | Imported directly by `lib/services/two-factor.ts` (`createOTP`) to verify existing TOTP enrolments; better-auth 1.7 carries its own 0.5.x copy. An upgrade must be verified against existing stored TOTP secrets before it ships. |
| `@types/node` | next major | The runtime is pinned to Node 24 (`.node-version`, `engines`); type definitions must not describe APIs the runtime lacks. Bump together with the runtime. |

## Overrides

`overrides` force a transitive dependency to a version its dependents' ranges
would not otherwise select. Every entry must be justified here and removed once
the upstream range includes a fixed version. Before deleting one, confirm with a
fresh resolve in a scratch directory: copy `package.json` there without the
override, run `bun install --lockfile-only --ignore-scripts && bun audit`.

| Package | Range | Reason |
|---|---|---|
| `minimatch` (under `@typescript-eslint/typescript-estree`) | `^11.0.5` | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) (glob-parts DoS, `>=7 <11.0.1`). `typescript-estree` still depends on `^10.2.2` and minimatch has no fixed 10.x. Scoped to that one dependent: the ESLint core and plugins depend on minimatch 3 (outside the advisory range), whose default-export API minimatch 11 removed. |

## Audit

`bun run audit` runs `bun audit` against the lockfile and fails on any advisory.
CI runs it as a separate job so a newly published advisory never masks the
lint, type, test, and build results. There are no ignored advisories; if one
ever has to be ignored (no fixed version exists and the vulnerable path is
unreachable), add `--ignore=<GHSA-id>` to the script **and** a row to this file
stating why the path is unreachable and when to re-check.
