#!/bin/sh
# Dump the database to <file>, or into <directory> under a timestamped name,
# then delete dumps that are too old. anonli-backup.service runs this daily, and
# deploy.sh before migrations inside a transient unit that loads
# /etc/anonli/anonli.env; it lives in its own file because systemd would apply
# its own ${VAR} expansion to inline shell in systemd-run arguments.
set -eu

out=${1:?usage: backup-db.sh <file|directory>}
: "${DATABASE_URL:?DATABASE_URL is not set}"
[ ! -d "$out" ] || out=${out%/}/$(date -u +%Y%m%dT%H%M%SZ)-daily.dump

# Every local user can read a process's arguments, so the password goes in the
# environment. libpq rejects Prisma-only URL parameters: drop the query string.
PGPASSWORD=$(node -p 'decodeURIComponent(new URL(process.env.DATABASE_URL).password)')
export PGPASSWORD
url=$(node -p 'const u = new URL(process.env.DATABASE_URL); u.password = ""; u.search = ""; u.href')

# Only a complete dump gets the final name.
trap 'rm -f -- "$out.partial"' EXIT
pg_dump --format=custom --no-owner --file="$out.partial" "$url"
mv -- "$out.partial" "$out"

# The privacy policy allows backups 30 days. Dumps go once they are 29 days old,
# because this runs once a day. Partial files are left only by a killed run.
find "$(dirname -- "$out")" -maxdepth 1 -type f \( -name '*.dump' -o -name '*.partial' \) -mtime +28 -delete
