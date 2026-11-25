#!/bin/sh
# Dump the database before migrations. deploy.sh runs this inside a transient
# unit that loads /etc/anonli/anonli.env; it lives in its own file because
# systemd would apply its own ${VAR} expansion to inline shell in systemd-run
# arguments.
set -eu

out=${1:?usage: backup-db.sh <file>}
: "${DATABASE_URL:?DATABASE_URL is not set}"

# libpq rejects Prisma-only URL parameters, so drop the query string.
exec pg_dump --format=custom --no-owner --file="$out" "${DATABASE_URL%%\?*}"
