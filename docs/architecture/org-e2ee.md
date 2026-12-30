# Team encryption keys

How a team shares encrypted Drops, Forms and alias labels without the server being able to read them. The server stores public keys and ciphertext only; every step that needs a plaintext key runs in a member's browser.

## Keys

| Key | Kind | Stored as |
| --- | --- | --- |
| Vault key | AES-256, one per user | Wrapped by the vault password (`UserSecurity`) |
| Identity keypair | P-256 ECDH, one per user | Public key in the clear, private key wrapped to the user's vault key (`UserSecurity`) |
| Team key | AES-256, one per team | Sealed to each member's identity public key (`OrganizationMemberKey`, a "grant") |
| Owner key | One per Drop or Form | Wrapped to the team key for team resources (`DropOwnerKey`, `FormOwnerKey` with `organizationId` set) |

Team alias labels and notes are encrypted with the team key directly.

Sealing uses an anonymous P-256 sealed box (`lib/crypto/asymmetric.ts`). It needs only the recipient's public key, so an admin can grant access to a member who is offline. The box does not authenticate its sender. The Form owner key and the Drop owner key use different wrapping schemes (AES-GCM payload and AES-KW); rotation must re-wrap each with its own.

The identity keypair is created whenever the vault becomes unlocked, and before a team key is seeded (`lib/vault/identity-keys.client.ts`). A password change keeps the vault key, so the same pair is published again. A new pair makes every grant sealed to the old public key unreadable, so publishing one deletes the user's grants in the same transaction (`publishIdentityKeys`).

## Generations

`Organization.orgKeyGeneration` is the authoritative generation of the team key, and 0 means the team has none yet. Grants and owner keys record the generation they were sealed at. A grant below the team's generation is stale and counts as no grant.

Every change of generation is a conditional update on this column, so of two concurrent changes only one wins. Clients that encrypt with the team key send the generation they used, and the server rejects a stale or missing one: otherwise a client with an old key, or with only a personal vault key, could store something nobody can open. The generation does not say which team the key belongs to, so the dashboard also sends the team's id (`orgKeyFields`): another tab may have switched the active team (`assertWrappedForScope`). A team API key belongs to one team and doesn't need this.

## Who may do what

- Owners and admins seed the key, list pending members, grant and rotate (`requireOrgKeyManager`).
- Any member may read or release their own grant, read the team's owner keys, and store the first key of a Drop. Replacing a Drop's key takes its creator, an owner or an admin, because the stored key is the only copy (`storeScopedDropKey`).
- A team that enforces 2FA gives no key material to a member without it. A suspended team accepts no key changes, but its members can still read (`requireOrgVaultAccess`).

## Seeding

`seedOrgKey` advances the generation by one and stores the seeder's own grant in one transaction. It runs when nobody holds the current team key:

- the team is new (generation 0), or
- the last holder lost the key: they reset their password, replaced their identity key, left, or were removed.

In the second case the old key is gone. Owner keys and labels sealed to it stay in the database but can never be opened again. The new key lets the team encrypt new content. If anyone still holds a current grant, seeding is refused, because a second key at the same generation would split the team.

The team page seeds automatically when an owner or admin opens it with an unlocked vault (`bootstrapOrgVault`).

## Grants

A member with an identity key but no current grant is pending. There is no queue: the missing grant is the state. When an owner or admin who holds the key opens the team page, their browser seals it to every pending member.

A member whose client cannot open their grant releases it (`releaseOwnMemberKey`), so that they become pending again. The release names the exact grant that failed, and the server keeps the last current grant, because it may be the only copy of the team key.

Removing a member, or leaving, deletes their grant and their team API keys. They may have kept a copy of the key, so the team is also asked to rotate it (`keyRotationRecommendedAt`).

## Rotation

Rotation replaces the team key so that a former member's copy opens nothing any more (`lib/services/vault/org-rotation.ts`):

1. An owner's or admin's browser downloads every owner key and alias label at the current generation, and re-wraps them to a new key.
2. The server applies the new generation, the new grants and all re-wrapped data in one serializable transaction, or nothing.
3. The submitted lists must match the database exactly. If a member, resource or label changed in between, the rotation fails with `ROTATION_DATA_CHANGED` and the client prepares it again.

Owner keys below the current generation belong to a lost team key. Rotation leaves them out, since nobody could re-wrap them. An owner key at the current generation that doesn't open with the team key was already unreadable. The client sends it back unchanged and reports how many there were, so that one bad key can't stop a former member's access from being revoked.

## Password reset and account deletion

A reset gives the user a new vault key, so everything sealed to the old one is unreadable. `purgePersonalVaultKeysOps` (`lib/vault/personal-purge.ts`) deletes their personal owner keys, grants and `UserSecurity` row. It never deletes team-owned owner keys: each is the only copy, and the rest of the team can still open it. If the user was the last holder, the team is seeded again as described above.
