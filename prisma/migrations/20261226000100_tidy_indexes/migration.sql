-- Deleting a user cascades to the invitations they sent.
CREATE INDEX "invitations_inviterId_idx" ON "invitations"("inviterId");

-- Copies of a unique index on the same column.
DROP INDEX IF EXISTS "recipients_verificationToken_idx";
DROP INDEX IF EXISTS "drop_recipients_tokenHash_idx";

-- The leading column of another index on the same table, which serves the same
-- lookups.
DROP INDEX IF EXISTS "aliases_userId_idx";
DROP INDEX IF EXISTS "alias_recipients_aliasId_idx";
DROP INDEX IF EXISTS "recipients_userId_idx";
DROP INDEX IF EXISTS "upload_chunks_fileId_idx";
DROP INDEX IF EXISTS "upload_tokens_formId_idx";
DROP INDEX IF EXISTS "drops_userId_idx";
DROP INDEX IF EXISTS "forms_userId_idx";
DROP INDEX IF EXISTS "members_organizationId_idx";
DROP INDEX IF EXISTS "organization_member_keys_organizationId_idx";

-- Labels are stored encrypted; nothing looks aliases up by the old plaintext one.
DROP INDEX IF EXISTS "aliases_userId_label_idx";
