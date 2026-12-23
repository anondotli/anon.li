# Changelog

Notable changes to anon.li's public surfaces: the REST API (`/api/v1`), the MCP server, and the
behavior API clients rely on. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Dates are UTC.

## Unreleased

### Added: encrypted subjects for PGP recipients

- Recipients have a new `pgp_encrypt_subject` field (default `false`), returned by every recipient
  route and settable with `PATCH /recipient/:id`. When it is on, forwarded copies encrypted to the
  recipient's PGP key show the subject as `[...]` and carry the real one inside the encrypted
  message (RFC 9788 header protection). Turning it on without a PGP key is `400 VALIDATION_ERROR`;
  `DELETE /recipient/:id/pgp` turns it off.

### Changed: subject encryption also hides recipient names

- With `pgp_encrypt_subject` on, forwarded copies encrypted to the recipient's PGP key also drop
  the display names from the outer `To` and `Cc` fields, leaving only the addresses. The original
  fields travel inside the encrypted message with the subject. `From` is unchanged.

### Changed: PGP keys that can't encrypt are rejected

- `PUT /recipient/:id/pgp` answers `400 VALIDATION_ERROR` for a key that parses but can't be
  encrypted to: expired, revoked, signing-only, or with only post-quantum encryption keys. These
  used to be saved, and mail to the recipient was then forwarded unencrypted. The error for
  post-quantum keys now says they aren't supported yet instead of calling them invalid.

### Changed: REST API v1 contract (breaking)

The v1 API now follows one contract, documented under
[Conventions](https://anon.li/docs/api#conventions). Clients built against the earlier shapes,
including older releases of the anon.li CLI and browser extension, need updating.

**Every endpoint**

- Every response uses the envelope: `{ "data": ..., "meta": { "request_id" } }` on success and
  `{ "error": { "message", "code", "details"? }, "meta": { "request_id" } }` on failure. This now
  includes rate limits (429, with `Retry-After`), limiter outages (503), drop download refusals
  (previously plain text) and the public drop and form reads (previously bare objects).
- Request and response fields and query parameters are snake_case. Requests with unknown fields are
  rejected with 400.
- Every validation failure is `400 VALIDATION_ERROR` with the message `Validation failed` and a
  `details` array of `{ field, message }`, field paths in snake_case. Malformed JSON is reported
  against the field `body`.
- Creates answer `201`. A `DELETE` that removes a resource answers `200` with
  `{ "id", "deleted": true }`.
- Plan limits are `402 UPGRADE_REQUIRED` everywhere, with `details.upgrade` in snake_case
  (`scope`, `current_tier`, `suggested_tier`, `current_value`, `limit_value`). The `PAYMENT_REQUIRED`
  code is gone. Custom-domain limits, previously `403`, follow the same rule.
- `limit` and `offset` are validated (`limit` 1–100, default 50) instead of being clamped.

**Aliases**

- `DELETE /alias/:id` answers `{ id, deleted: true }`.
- `/aliases` (the Bitwarden integration) is unchanged.

**Domains**

- Every route returns the same domain object, `dns_records` included. `POST /domain/:id/dkim` returns
  the updated domain; its record moved from `dkim_record` to `dns_records.dkim`. `POST
  /domain/:id/verify` returns the domain plus `dns_verified`.

**Recipients**

- Create, update and both PGP routes return the full recipient. `DELETE /recipient/:id/pgp` no longer
  answers `{ removed: true }`. `POST /recipient/:id/verify` answers `{ id, verification_sent: true }`.

**Account**

- `GET /me`: `drops.count` and `forms.count` are now `used`; `features` keys are snake_case
  (`custom_key`, `download_limits`, `no_branding`, `download_notifications`, `file_preview`,
  `recipient_controls`, `access_logs`); `limits.api_requests` and `limits.api_requests_by_product`
  are replaced by `limits.api_requests_per_month` (`{ alias, drop, form }`).
- `POST /checkout` takes `promo_code` (was `promoCode`) and accepts `product: "form"`.
- `POST /vault/drop-keys` answers `201`; `GET /vault/drop-keys` reads `drop_id` only.

**Drops**

- `POST /drop` takes `encrypted_title`, `encrypted_message`, `max_downloads`, `custom_key`,
  `custom_key_data`, `custom_key_iv`, `hide_branding`, `notify_on_download`, `file_count`,
  `turnstile_token` and `owner_key: { wrapped_key, vault_id, vault_generation }`, and answers `201`.
- `GET /drop` items are snake_case (`encrypted_title`, `max_downloads`, `file_count`, `total_size`,
  ...) without duplicate camelCase keys.
- `GET /drop/:id` returns the metadata in the envelope, snake_case.
- `POST /drop/:id/file` takes `encrypted_name`, `mime_type`, `chunk_count`, `chunk_size` and
  `form_field_id`, and answers `201` with `{ file_id, upload_id, upload_urls }`.
- `PATCH /drop/:id?action=finish` takes `files: [{ file_id, chunks: [{ chunk_index, etag }] }]`.
  `complete` and `finish` answer `{ id, upload_complete: true }`; `complete` no longer needs a body.
- `PATCH /drop/:id?action=toggle` answers `{ id, disabled }` and accepts an optional
  `{ "disabled": true | false }` to set the state instead of flipping it.
- `DELETE /drop/:id/file/:fileId` takes `upload_id` (was `s3UploadId`); a mismatched upload ID is
  `403`, not `401`.
- `POST /drop/:id/download` answers `{ download_urls }`; `GET /drop/:id/file/:fileId` answers
  `{ url }` in the envelope.
- Download refusals report their reason: `404 NOT_FOUND` (missing, or restricted without a valid
  recipient token), `409 DROP_NOT_READY`, `403 DROP_DISABLED`, `410 DROP_EXPIRED`,
  `410 DOWNLOAD_LIMIT_REACHED`, `410 TAKEN_DOWN`.
- Recipients: list items are snake_case; `POST` answers `201` with each new recipient's
  `access_token` (was `token`), or `200` when it only changed the restriction; `DELETE` answers
  `{ id, revoked: true }`.

**Forms**

- `POST /form` takes `public_key`, `wrapped_private_key`, `vault_id`, `vault_generation`,
  `org_key_generation`, `allow_file_uploads`, `max_file_size_override`, `max_submissions`,
  `closes_at`, `hide_branding`, `notify_on_submission`, `custom_key`, `custom_key_data`,
  `custom_key_iv` and `custom_key_verifier`, and answers `201`. The form `schema` document keeps its
  own (camelCase) format.
- `PATCH /form/:id` takes the same snake_case fields (plus `active` and `disabled_by_user`);
  `?action=toggle` answers `{ id, disabled }` and accepts an optional `{ "disabled": true | false }`.
- `GET /form/:id` (the public form) answers in the envelope; a taken-down form is
  `410 TAKEN_DOWN`, for reads and submissions alike (submissions answered `403`).
- `GET /form` reads `include_deleted`; `GET /form/:id/submission` reads `unread_only`. Both use the
  shared pagination (default page size 50, was 25).
- `POST /form/:id/submit` takes `ephemeral_pub_key`, `encrypted_payload`, `attached_drop_id`,
  `attachment_upload_token`, `attachment_manifest: [{ field_id, file_id, size, mime_type }]`,
  `turnstile_token` and `custom_key_proof`, and answers `201`.
- `POST /form/:id/unlock` takes `custom_key_proof`.
- `POST /form/:id/upload-token` takes `files: [{ field_id, size, mime_type }]`, `turnstile_token` and
  `custom_key_proof` (the unused `file_count` is gone) and answers `201`. `DELETE` answers
  `{ id: <drop_id>, deleted: true }`; a missing `X-Upload-Token` is `401` (was `400`).
- `DELETE /form/:id` and `DELETE /form/submission/:sid` answer `{ id, deleted: true }`.

