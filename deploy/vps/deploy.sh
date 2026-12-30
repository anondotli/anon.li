#!/usr/bin/env bash
# Deploy anon.li. Run as the deploy user (it uses sudo where needed):
#
#   bash /opt/anonli/deploy/vps/deploy.sh
#
# Pulls the checkout, backs up the database (which also fails fast on a bad
# DATABASE_URL), builds a fresh copy under /srv/anonli/releases while the live
# app keeps serving, applies migrations, then points /srv/anonli/current at the
# new copy and restarts. If the new copy does not
# come up, the previous one is restored. See docs/runbooks/vps-deployment.md.
set -euo pipefail

SRC=/opt/anonli
RELEASES=/srv/anonli/releases
CURRENT=/srv/anonli/current
BACKUPS=/srv/anonli/backups
ENV_FILE=/etc/anonli/anonli.env
READY_URL=http://127.0.0.1:3000/api/health/ready
KEEP_RELEASES=3

step() { printf '\n==> %s\n' "$*"; }
die() {
    printf 'error: %s\n' "$*" >&2
    exit 1
}

[[ $EUID -ne 0 ]] || die "run as the deploy user, not root"
cd "$SRC"

# Pull, then run the freshly pulled copy of this script.
if [[ ${1-} != --pulled ]]; then
    step "Pulling"
    git pull --ff-only
    exec bash "$SRC/deploy/vps/deploy.sh" --pulled
fi

# One deploy at a time. The checkout directory itself is the lock, so there is
# no file to create or clean up. Not before the pull: git can leave a background
# gc behind that would inherit and keep the lock.
exec 9<"$SRC"
flock -n 9 || die "another deploy is running"

# Without these, every request that needs the client IP fails.
sudo grep -Eq '^TRUSTED_PROXY_PROVIDER="?cloudflare"?$' "$ENV_FILE" ||
    die "set TRUSTED_PROXY_PROVIDER=cloudflare in $ENV_FILE"
if sudo grep -q '^VERCEL' "$ENV_FILE"; then
    die "delete the VERCEL* lines from $ENV_FILE"
fi
sudo grep -Eq '^NEXT_SERVER_ACTIONS_ENCRYPTION_KEY="?[A-Za-z0-9+/]' "$ENV_FILE" ||
    printf 'warning: NEXT_SERVER_ACTIONS_ENCRYPTION_KEY is not set in %s; pages open during this deploy will fail on save until reloaded (runbook step 4).\n' "$ENV_FILE" >&2
command -v bun >/dev/null || die "bun is not on your PATH"
# The service runs Node from systemd's search path, not from yours.
PATH=/usr/local/bin:/usr/bin command -v node >/dev/null ||
    die "install Node.js 24 system-wide (runbook step 1); the service cannot use a per-user Node"

# Build steps load the production env exactly as the service does, and their
# RAM is capped at half the host's (1-4 GB) so a build spike spills to swap
# instead of starving PostgreSQL or the mail server. systemd expands ${VAR} in
# these arguments, so shell snippets that need $ live in script files.
mem_mib=$(awk '/^MemTotal:/ { print int($2 / 2048) }' /proc/meminfo)
mem_mib=$((mem_mib < 1024 ? 1024 : mem_mib > 4096 ? 4096 : mem_mib))
# A cold build needs ~4-5 GB in all, on top of what the host already runs.
total_mib=$(awk '/^(MemTotal|SwapTotal):/ { kib += $2 } END { print int(kib / 1024) }' /proc/meminfo)
if ((total_mib < 6144)); then
    printf 'warning: RAM + swap is %s MiB; the build may be OOM-killed. Add swap (runbook step 2).\n' "$total_mib" >&2
fi
# Commands go through /usr/bin/env so they resolve from your PATH (bun may be
# per-user); systemd's own executable lookup ignores PATH.
run() {
    sudo systemd-run --quiet --wait --pipe --collect --uid="$(id -un)" --nice=10 \
        --working-directory="$release" --setenv=PATH="$PATH" -p EnvironmentFile="$ENV_FILE" \
        -p MemoryMax="${mem_mib}M" -p IOSchedulingClass=idle -- /usr/bin/env "$@"
}

# First run: create the deploy-owned layout (the app user only gets .next).
if [[ ! -d $RELEASES || ! -d $BACKUPS ]]; then
    sudo install -d -o "$(id -un)" -g "$(id -gn)" -m 0755 "${RELEASES%/*}" "$RELEASES"
    sudo install -d -o "$(id -un)" -g "$(id -gn)" -m 0700 "$BACKUPS"
fi

release="$RELEASES/$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short=12 HEAD)"
step "Preparing ${release##*/}"
mkdir "$release"
activated= settled= previous=
# Stopped early (Ctrl-C, a dropped SSH session, a failed step): remove the new
# copy, and put the previous one back if the new one is live but was never ready.
finish() {
    # Writing to a closed terminal fails, and that must not stop the rollback.
    set +e
    trap '' HUP INT TERM PIPE
    [[ -z $settled ]] || return
    if [[ -n $activated ]]; then
        # Nothing to go back to on a first deploy.
        [[ -n $previous && $previous != "$release" ]] || return
        printf 'stopped before the release was ready; restoring %s\n' "${previous##*/}" >&2
        switch_to "$previous"
        restart_app
    fi
    sudo rm -rf -- "$release"
}
trap finish EXIT
git archive HEAD | tar -x -C "$release"

step "Backing up the database"
run /bin/sh deploy/vps/backup-db.sh "$BACKUPS/${release##*/}.dump"

step "Installing and building"
# NODE_ENV=production would skip the devDependencies the build needs.
run -u NODE_ENV bun install --frozen-lockfile
# VPS_BUILD=1 skips the type check and the never-reused build cache (see
# next.config.ts). Node sizes its heap from the RAM cap, which is too small for
# the build; let the heap spill to swap instead.
run NODE_OPTIONS=--max-old-space-size=3072 VPS_BUILD=1 bun run build

step "Migrating"
run bun run db:migrate:deploy

# Unit files are linked from the checkout, so reload them with every restart.
restart_app() { sudo systemctl daemon-reload && sudo systemctl restart anonli.service; }
wait_ready() {
    for _ in $(seq 45); do
        if curl -fs -o /dev/null --max-time 5 "$READY_URL"; then return 0; fi
        sleep 2
    done
    return 1
}
switch_to() { ln -sfn "$1" "$CURRENT.new" && mv -Tf "$CURRENT.new" "$CURRENT"; }

step "Switching"
# The app may write only its ISR/image cache (ReadWritePaths in anonli.service).
sudo chown -R anonli:anonli "$release/.next"
previous=$(readlink -e "$CURRENT" || true)
activated=1
switch_to "$release"

if ! { restart_app && wait_ready; }; then
    sudo journalctl -u anonli.service -n 40 --no-pager >&2 || true
    outcome="there is no previous release to go back to"
    if [[ -n $previous && $previous != "$release" ]]; then
        step "Not ready; rolling back to ${previous##*/}"
        switch_to "$previous"
        restart_app || true
        if wait_ready; then
            outcome="${previous##*/} is live again"
        else
            outcome="${previous##*/} was restored but is not ready either; the site may be down"
        fi
        # A release that never worked must not push a working one out of the kept set.
        sudo rm -rf -- "$release"
    fi
    settled=1
    die "${release##*/} did not become ready; $outcome (migrations stay applied)"
fi
settled=1

find "$RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r | tail -n +$((KEEP_RELEASES + 1)) |
    while IFS= read -r old; do
        [[ $RELEASES/$old == "$release" || $RELEASES/$old == "$previous" ]] || sudo rm -rf -- "${RELEASES:?}/$old"
    done

step "Deployed ${release##*/}"
