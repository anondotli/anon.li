# Changelog

Notable changes to anon.li's public surfaces: the REST API (`/api/v1`), the MCP server, and the
behavior API clients rely on. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Dates are UTC.

## Unreleased

### Changed: owner keys of team Drops need `org_key_generation`

- For a team drop, `owner_key` in `POST /drop`, and `POST /vault/drop-keys`, now require
  `org_key_generation`: the generation of the team key the Drop key is wrapped to. Without it the
  request answers `400 VALIDATION_ERROR` and stores nothing. Such keys used to be accepted even when
  they were wrapped to a personal vault, and then nobody in the team could open the drop. A team
  drop without an `owner_key` can still be created.
- If it isn't the team's current generation, or the team key changes during the request, the answer
  is `409 ORG_KEY_GENERATION_MISMATCH`. Sending the field for a personal drop is `409 CONFLICT`.

### Changed: who can replace a team Drop's stored key

- `POST /vault/drop-keys` with a team API key answers `403 FORBIDDEN` for a drop that already has a
  key, unless the API key's creator also created the drop.

### Changed: outdated team keys in `POST /form`

- A team form whose `org_key_generation` is no longer current now gets `409 ORG_KEY_GENERATION_MISMATCH`
  instead of `400 VALIDATION_ERROR`, like Drops and aliases. Wrap the key again and retry.

### Changed: aliases a previous owner left on a custom domain

- `POST /alias` on a custom domain you have verified replaces an alias that a previous owner of the
  domain left behind. It used to answer `409 CONFLICT`. An alias taken down for abuse is not replaced.

### Fixed: drops that reached their download limit

- `GET /drop/:id`, `POST /drop/:id/download` and `GET /drop/:id/file/:fileId` answer
  `410 DOWNLOAD_LIMIT_REACHED`, as documented, once a drop has no downloads left. They used to answer
  `404 NOT_FOUND`. The drop is deleted within two days, and then the answer is `404`.

### Added: `notified` for new Drop recipients

- `POST /drop/:id/recipients` returns `notified` for each added recipient: whether the share email was
  sent. It is `false` when `notify` wasn't set.

### Changed: limits on emailing Drop recipients

- With `notify`, `POST /drop/:id/recipients` is refused, and adds nobody, when the drop can't be
  downloaded: `404 NOT_FOUND`, `409 DROP_NOT_READY`, `403 DROP_DISABLED`, `410 DROP_EXPIRED`,
  `410 DOWNLOAD_LIMIT_REACHED` or `410 TAKEN_DOWN`. Requests that send email are also limited to 20
  per hour per account (`429 RATE_LIMITED`).

### Changed: deleted `anon.li` addresses stay reserved

- An address on `anon.li` that was deleted can only be created again by the account or team that
  deleted it. For anyone else, `POST /alias` answers `409 CONFLICT`. Addresses deleted before this
  change are not covered.

### Changed: aliases disabled for abuse can't be deleted

- `DELETE /alias/:id` and the MCP tool `delete_alias` answer `403 FORBIDDEN` for an alias that an
  administrator took down.

### Changed: `alias_count` includes secondary recipients

- A recipient's `alias_count` counts every alias that forwards to it, not only those where it is the
  primary recipient. `DELETE /recipient/:id` answers `400 VALIDATION_ERROR` while any alias still
  forwards to it, as documented.

### Changed: undelivered verification emails are a 503

- Adding a recipient, or resending its verification email, answers `503 SERVICE_UNAVAILABLE` instead
  of `400 VALIDATION_ERROR` when the email can't be sent.

### Changed: deleting a form closes it immediately

- `DELETE /form/:id` closes the form before removing its attachments, so no submission can arrive
  while it is being deleted. `include_deleted=true` on `GET /form` returns a deleted form only while
  its deletion is still finishing.

### Changed: MCP describes disabled aliases correctly

- `toggle_alias` now says that `active: false` rejects incoming mail and that senders get a bounce. It
  used to say the mail was silently discarded. The behavior is unchanged.

### Fixed: creating an alias before the first dashboard visit

- `POST /alias` and `create_alias` without a recipient forward to the account's own verified address
  when the account has no default recipient yet. They used to answer `400 VALIDATION_ERROR` until the
  dashboard had been opened once.
- An unverified default recipient is no longer used for a new alias. Mail to that alias would have
  been rejected.

### Fixed: a failed DNS lookup no longer un-verifies a domain

- `POST /domain/:id/verify` answers `503 DNS_LOOKUP_FAILED` and changes nothing when a DNS lookup
  times out or the resolver fails. Missing records still un-verify the domain, and its owner now gets
  an email about it.

### Fixed: simultaneous requests no longer fail with 500

- Creating aliases, domains or recipients at the same time is retried on the server. If the conflict
  persists, the answer is `503 SERVICE_UNAVAILABLE`. When two requests create the same address, the
  second gets `409 CONFLICT`.

### Fixed: cancelled uploads no longer block new ones

- `POST /drop/:id/file` no longer counts unfinished drops without files toward the limit of 10
  unfinished drops (`429 RATE_LIMITED`). A cancelled upload leaves such a drop behind, and a team API
  key cannot delete it.

### Fixed: file declarations with one chunk

- `POST /drop/:id/file` answers `400 VALIDATION_ERROR` instead of `500` when `size` doesn't fit
  `chunk_size` for a single-chunk file, or when a part would be larger than 5 GiB.

### Fixed: form attachment uploads can't be blocked by unverified requests

- `POST /form/:id/upload-token` counts a request against the form's shared hourly limit only after its
  body is valid and the Turnstile challenge has passed. A form accepts up to 50 uploads in progress at
  once (previously 10).

### Fixed: rate limits during a Redis timeout

- Rate limits that refuse requests while the limiter is unavailable also answer `503` when it doesn't
  respond in time. Such requests used to be let through.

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
including the anon.li CLI up to 1.1.0 and the browser extension up to 2.0.0, need updating.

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

