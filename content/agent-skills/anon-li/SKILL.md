---
name: anon-li
description: Manage anon.li email aliases, recipients, encrypted drop metadata, and end-to-end encrypted forms through the MCP server or REST API.
---

# anon.li

Use this skill when the user wants to work with anon.li resources:

- Create, list, toggle, or delete email aliases
- Add or inspect verified recipients
- Review or manage encrypted drop metadata
- List, toggle, or delete end-to-end encrypted forms (submission contents cannot be read by agents — they are E2EE)
- Connect an agent to anon.li through MCP

## Prefer MCP when available

If the client supports the Model Context Protocol and the user can complete an
OAuth sign-in, prefer the anon.li MCP server:

`https://anon.li/api/mcp`

This is the safest default for agent-driven workflows because anon.li scopes
access with OAuth and exposes purpose-built tools for aliases, recipients, and
drop management.

Use the MCP documentation for connection details and tool behavior:

- `https://anon.li/docs/api/mcp`

## REST API fallback

If MCP is not available, use the REST API:

- Base URL: `https://anon.li/api/v1`
- Auth: `Authorization: Bearer <api_key>`

Every endpoint uses snake_case fields and the same response envelope, error
codes and pagination: `https://anon.li/docs/api#conventions`.

Relevant documentation:

- Aliases: `https://anon.li/docs/api/alias`
- Recipients: `https://anon.li/docs/api/recipient`
- Domains: `https://anon.li/docs/api/domain`
- Drops: `https://anon.li/docs/api/drop`
- Forms: `https://anon.li/docs/api/form`
- Account (plan, usage, vault): `https://anon.li/docs/api/account`

## Constraints

- Alias labels and notes are vault-encrypted client-side and are not available
  to third-party agents unless the user has explicitly provided compatible
  vault material.
- Drop file contents and filenames are end-to-end encrypted and are not exposed
  through MCP.
- Form submission payloads are end-to-end encrypted with a per-form keypair;
  MCP exposes only form metadata (titles, counts, state). Creating forms or
  decrypting submissions requires client-side vault access and cannot be done
  by a remote agent.
- Creating or uploading Drop file contents requires client-side encryption.
  Remote agents should not fabricate encryption flows they cannot actually run.

## Good defaults

- Prefer creating aliases with the default recipient unless the user specifies
  another verified destination.
- Prefer MCP for account management and status checks.
- Use REST endpoints for direct application integrations or when the user
  explicitly asks for raw HTTP examples.
- Link the user to anon.li docs when they need endpoint-specific request and
  response details.
