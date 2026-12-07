-- Per-recipient opt-in to hide the subject of PGP-encrypted forwards. Read by
-- the mail server (anon.li-mx lib/db.js), so this migration must be applied
-- before a mail server release that selects the column.
ALTER TABLE "recipients" ADD COLUMN "pgp_encrypt_subject" BOOLEAN NOT NULL DEFAULT false;
