# Cron operations

Production schedules are systemd timers on the VPS ([`deploy/vps/`](../deploy/vps/), set up per the [VPS deployment runbook](runbooks/vps-deployment.md)). All times are UTC. Each timer starts `anonli-cron@<job>.service`, which runs `deploy/vps/cron.sh`. That script waits until the local app answers `/api/health`, then calls `http://127.0.0.1:3000/api/cron/<job>` with the base `CRON_SECRET`, passing it to curl on stdin. `Persistent=true` makes a run missed while the host was down start once after boot.

There are only two schedules. Daily workloads sit behind a single aggregator, which fans out to the dedicated job routes via internal HTTP calls. Each job still runs as its own request with its own auth scope, Redis lock, and error reporting; the aggregator only dispatches and reports. Jobs are dispatched **concurrently**, each bounded by a per-job timeout (`JOB_TIMEOUT_MS`, 270 s). A job that times out from the aggregator's point of view keeps running and is reported as `timed out` in the aggregator response. Jobs that touch the same rows (e.g. Drop deletion in billing and cleanup) claim them atomically, so concurrent dispatch is safe. To add a new daily workload, add its route to `DAILY_JOBS` in `app/api/cron/daily/route.ts`; add a new timer only for a workload that genuinely needs an independent schedule.

The aggregator dispatches to `CRON_DISPATCH_ORIGIN`, which `anonli.service` sets to the loopback address, so the jobs do not depend on Cloudflare or the tunnel. Without that variable it uses `NEXT_PUBLIC_APP_URL`; behind Cloudflare a sub-job slower than 100 seconds is then reported as failed with status 524 while it keeps running in the app. The destination is never taken from the request, because the dispatch carries `CRON_SECRET`.

| UTC schedule | Timer | Route | Responsibility |
| --- | --- | --- | --- |
| Daily, 01:00 | `anonli-cron-daily.timer` | `/api/cron/daily` | Aggregator; concurrently dispatches the jobs below (per-job timeout) |
| Daily, via `/api/cron/daily` | | `/api/cron/domains` | Remove stale unverified domains and rotate ownership re-verification batches |
| Daily, via `/api/cron/daily` | | `/api/cron/billing` | Downgrade lifecycle, crypto renewal reminders, and Stripe reconciliation |
| Daily, via `/api/cron/daily` | | `/api/cron/cleanup` | Drop, Form, orphaned-file, expired-session, and expired OAuth token cleanup; includes incomplete uploads. Also finishes account deletions that were interrupted |
| Daily, via `/api/cron/daily` | | `/api/cron/drip` | Welcome lifecycle emails |
| Daily, via `/api/cron/daily` | | `/api/cron/crypto-recovery` | Pending-invoice reminders and expiry |
| Daily, via `/api/cron/daily` | | `/api/cron/business-snapshot` | Business metrics snapshot |
| Tuesday, 15:00 | `anonli-cron-weekly.timer` | `/api/cron/heavy-user-upsell` | Rate-limited free-user upsell email |

## Deployment requirements

- Generate `CRON_SECRET` with `openssl rand -base64 32` and set it in `/etc/anonli/anonli.env`. The timers read it from there.
- Set working `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` values. Jobs fail closed when a distributed lock cannot be acquired.
- Every route is forced dynamic to prevent cached responses.
- Timer and service units are linked from the checkout (`/opt/anonli/deploy/vps/`), and every deploy reloads systemd, so edits to existing units apply on the next deploy. A newly added timer still needs `sudo systemctl enable --now /opt/anonli/deploy/vps/<name>.timer` once. Check with `systemctl list-timers 'anonli-*'`.

## Reliability model

Each workload has an independent Redis lock, so a manual trigger overlapping a scheduled run cannot execute the same job twice. Destructive operations are state-guarded, and cron-originated Resend calls use provider idempotency keys in addition to longer-lived Redis deduplication.

Timers do not retry failed runs. Routes return HTTP 500 for thrown errors and partial failures, so the unit fails, the journal reflects the run accurately, and `anonli-alert@.service` sends a message if [alerts](runbooks/vps-deployment.md#alerts) are configured; the next scheduled run processes the remaining state. Keep batch queries bounded and idempotent when adding work.

The cleanup route is the only scheduled owner of incomplete-upload cleanup. Do not add a separate staging cleanup: it would duplicate destructive work.

## Incident checks

1. `systemctl list-timers 'anonli-*'` shows the last and next run. `journalctl -u anonli-cron@daily.service` shows the aggregator response; its `failed` field names the failed job(s). The jobs' own log lines are in `journalctl -u anonli`.
2. Check Upstash availability and lock errors before retrying destructive work.
3. Check PostgreSQL, R2, Resend, Stripe, and NOWPayments according to the failed subtask in the JSON response.
4. After the cause is fixed, rerun only the affected route with `systemctl start anonli-cron@<job>.service` (e.g. `anonli-cron@cleanup.service`); its lock and state guards make a retry safe. There is no need to rerun the whole daily aggregator. A response of `"skipped": "lock-held"` means that nothing ran: another run is active, or one was killed and its lock has not expired yet (15 minutes for most jobs).
