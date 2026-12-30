#!/bin/sh
# Post "<unit> failed on <host>" to ALERT_WEBHOOK_URL (anonli-alert@.service).
# The message names nothing else; the details are in the journal.
set -eu

unit=${1:?usage: alert.sh <unit>}

if [ -z "${ALERT_WEBHOOK_URL-}" ]; then
    echo "$unit failed; ALERT_WEBHOOK_URL is not set, so nobody was notified" >&2
    exit 0
fi

# The URL is a credential: it reaches curl on stdin, not in the argument list.
printf 'url = "%s"\n' "$ALERT_WEBHOOK_URL" |
    curl --config - --fail -sS -o /dev/null --max-time 20 --retry 2 \
        --header 'Content-Type: text/plain' --data-binary "$unit failed on $(uname -n)"
