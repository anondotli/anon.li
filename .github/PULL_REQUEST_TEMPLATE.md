<!-- Thanks for contributing to anon.li! -->

## What & why

<!-- Summarize the change and the problem it solves. Link the related issue if any. -->

Closes #

## Testing

<!-- How did you verify this? Commands run, manual steps, new tests added. -->

## Database migration

<!-- If prisma/schema.prisma changed: name the new migration and describe any
     data backfill, locking, or deploy-order concerns. Otherwise write "None". -->

## Screenshots

<!-- Required for UI changes: before/after, light and dark mode. Otherwise delete this section. -->

## Checklist

- [ ] `bun run check` passes (lint, typecheck, dead-code check, audit, tests, build)
- [ ] Strict TypeScript, no `any`
- [ ] Schema changes ship as a new migration (`bun run db:migrate --name …`); committed migrations are never edited
- [ ] Security-sensitive paths (crypto, vault, auth, billing, abuse reporting): change is small and has focused tests
- [ ] Public API changes are reflected in `content/docs/api/` and `CHANGELOG.md`
- [ ] I agree my contributions are licensed under AGPL-3.0 (see [CONTRIBUTING.md](https://github.com/anondotli/anon.li/blob/main/CONTRIBUTING.md))
