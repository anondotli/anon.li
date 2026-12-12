#!/bin/sh
# Invoke one anon.li cron route on the local app (anonli-cron@.service).
# CRON_SECRET comes from the unit's EnvironmentFile and reaches curl on stdin,
# so it never appears in a process argument list.
set -eu

job=${1:?usage: cron.sh <job>}
case $job in
    *[!a-z-]*)
        echo "invalid job name: $job" >&2
        exit 2
        ;;
esac
: "${CRON_SECRET:?CRON_SECRET is not set}"

origin=${ANONLI_LOCAL_ORIGIN:-http://127.0.0.1:3000}

# After a reboot, Persistent= timers can fire before the app is listening.
tries=0
until curl -fs -o /dev/null --max-time 5 "$origin/api/health"; do
    tries=$((tries + 1))
    if [ "$tries" -ge 60 ]; then
        echo "app at $origin did not come up" >&2
        exit 1
    fi
    sleep 5
done

printf 'Authorization: Bearer %s\n' "$CRON_SECRET" |
    curl --fail-with-body -sS --max-time 900 --header @- "$origin/api/cron/$job"
echo
