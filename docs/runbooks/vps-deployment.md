# VPS deployment

Production runs on a single Debian host (12 or newer) under systemd. The same host may also run PostgreSQL and the Haraka mail server. A Cloudflare Tunnel is the only ingress:

```
browser ─► Cloudflare edge (TLS, cache, WAF) ─► cloudflared (outbound tunnel)
        ─► next start on 127.0.0.1:3000 ─► PostgreSQL on loopback, Upstash, R2, Stripe, Resend …
```

The app listens on loopback only. With `TRUSTED_PROXY_PROVIDER=cloudflare` it trusts `cf-connecting-ip` for rate limits and abuse-report IP hashing, so it must be unreachable except through Cloudflare. The MX record already reveals the host's IP, so a public listener could be hit directly with a forged header.

## How it fits together

Two accounts:

- **`deploy`** is the admin login (SSH, sudo). It owns the git checkout and runs deploys.
- **`anonli`** only runs the app. It has no shell or sudo, and the service sandbox lets it write nothing except the app's cache.

| Path | Purpose |
| --- | --- |
| `/opt/anonli` | Git checkout, owned by `deploy`. The systemd units are linked from `deploy/vps/` here. |
| `/srv/anonli/releases/<UTC time>-<sha>/` | Built copies; the newest three and the previously live one are kept |
| `/srv/anonli/current` | Symlink to the live copy |
| `/srv/anonli/backups/*.dump` | Daily and pre-migration database dumps, deleted after 29 days; see [Backups](#backups) |
| `/etc/anonli/anonli.env` | Production environment, root-only (`0600`) |

`deploy/vps/deploy.sh` does the following:

1. Pulls the checkout.
2. Extracts a clean copy into a new release directory and dumps the database. The dump comes first, so a wrong `DATABASE_URL` fails within seconds rather than after a build.
3. Runs `bun install` and `bun run build` in the new directory, then `prisma migrate deploy`. The live app keeps serving the previous copy throughout.
4. Repoints `current` and restarts the app.

Each build step runs in a transient systemd unit. That unit loads `/etc/anonli/anonli.env` the same way the service does, caps the step's RAM, and gives it idle I/O priority, so PostgreSQL and the mail server stay responsive. If the app does not answer `/api/health/ready` within about 90 seconds, the script restores the previous copy, deletes the failed one, and reports whether the previous copy came back. Migrations are not reverted. Only one deploy can run at a time.

| File in `deploy/vps/` | Role |
| --- | --- |
| `anonli.service` | Next.js server: loopback, sandboxed, memory-capped |
| `anonli-cron@.service`, `anonli-cron-*.timer`, `cron.sh` | Cron schedules; see [cron operations](../cron-operations.md) |
| `anonli-backup.service`, `anonli-backup.timer`, `backup-db.sh` | Daily database dump; `deploy.sh` uses the same script |
| `anonli-alert@.service`, `alert.sh` | Message when a unit fails; see [Alerts](#alerts) |
| `journald-retention.conf` | Six-day log retention for the whole host |
| `deploy.sh` | Deploys |
| `cloudflared.yml` | Tunnel ingress template |

## First-time setup

Run these as `deploy`.

### 1. Packages

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git jq
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh
sudo bash /tmp/nodesource_setup.sh
sudo apt-get install -y nodejs
sudo npm install -g bun@1.4.3
node --version && bun --version && pg_dump --version
```

`pg_dump` must be at least the server's major version (PostgreSQL 18). If it is missing or older, install `postgresql-client-18` from the PGDG repository:

```bash
sudo apt-get install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
sudo apt-get install -y postgresql-client-18
```

### 2. Swap

A cold build needs about 4–5 GB on top of what the host already runs. Builds are capped at half the RAM and spill the rest to swap, so make RAM plus swap at least 8 GB on a small host. The cap means the swapping hits the build, not PostgreSQL or the mail server; it only makes the build slower. Check what exists first (`swapon --show`). To create a swap file:

```bash
sudo fallocate -l 6G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

To grow an existing one instead (its `/etc/fstab` line stays as it is):

```bash
sudo swapoff /swapfile && sudo fallocate -l 6G /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
```

### 3. App user, directories, checkout

```bash
sudo useradd --system --home-dir /srv/anonli --shell /usr/sbin/nologin anonli
sudo install -d -o deploy -g deploy /opt/anonli
```

The deploy script creates `/srv/anonli` on its first run.

Every deploy runs `git pull` as `deploy`, so give it a read-only GitHub deploy key instead of typing a token each time:

```bash
ssh-keygen -t ed25519 -N '' -C "anonli deploy key" -f ~/.ssh/anonli_deploy
cat ~/.ssh/anonli_deploy.pub
printf 'Host github.com\n  IdentityFile ~/.ssh/anonli_deploy\n  IdentitiesOnly yes\n' >> ~/.ssh/config
```

Add the printed public key under the repository's **Settings → Deploy keys**, leaving write access off. Then:

```bash
ssh -T git@github.com
git clone git@github.com:anondotli/anon.li.git /opt/anonli
```

On first connect, `ssh -T` asks you to trust GitHub's host key. Accept it only if the ED25519 fingerprint is `SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU`. It then prints a greeting naming the repository. For an existing HTTPS clone, switch it with `git -C /opt/anonli remote set-url origin git@github.com:anondotli/anon.li.git`.

### 4. Environment

Start from the current production values. From a machine where the repository is linked to the Vercel project:

```bash
umask 077
bunx vercel env pull --environment=production ~/anonli-prod.env
scp ~/anonli-prod.env deploy@<vps>:/tmp/anonli.env && rm ~/anonli-prod.env
```

Vercel returns variables marked Sensitive as empty strings. Fill those in from wherever the original values are stored. On the VPS:

```bash
sudo install -d -m 0755 /etc/anonli
sudo install -o root -g root -m 0600 /tmp/anonli.env /etc/anonli/anonli.env && shred -u /tmp/anonli.env
sudo sed -i '/^VERCEL/d' /etc/anonli/anonli.env
sudo nano /etc/anonli/anonli.env
```

Edits:

- `DATABASE_URL`: point the host at `127.0.0.1`. Loopback connects without TLS (`lib/infra/database-ssl.ts`). If `pg_hba.conf` only allows TLS, append `?sslmode=require&uselibpqcompat=true`; without the second parameter the app also verifies the certificate and rejects a self-signed one.
- `NEXT_PUBLIC_APP_URL="https://anon.li"`.
- `TRUSTED_PROXY_PROVIDER="cloudflare"`.
- No `VERCEL*` lines. They are left over from the previous hosting, and the deploy refuses to run while any are present.
- `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`: generate it once with `openssl rand -base64 32` and keep it. Without it, every build uses a new key, and pages that were open during a deploy fail on save until they are reloaded.
- `ALERT_WEBHOOK_URL`: optional; see [Alerts](#alerts).
- Do not add `NODE_ENV`; the service sets it.
- **Never generate new values** for `AUTH_SECRET` (sessions, 2FA secrets, vault HMACs, unsubscribe links), `DKIM_ENCRYPTION_KEY` (stored DKIM private keys), `REPORT_ENCRYPTION_KEY` (stored abuse reports), `IP_HASH_PEPPER`, or the Stripe/NOWPayments webhook secrets. Each must match production, or existing data becomes unreadable.

The file uses systemd `EnvironmentFile=` syntax (`KEY="value"`, one per line). systemd reads it as root, so nothing else needs access.

### 5. Link the units and deploy

```bash
sudo systemctl link /opt/anonli/deploy/vps/anonli-cron@.service
sudo systemctl enable /opt/anonli/deploy/vps/anonli.service
bash /opt/anonli/deploy/vps/deploy.sh
```

Check it locally before exposing it:

```bash
curl -s http://127.0.0.1:3000/api/health/ready; echo
curl -s -o /dev/null -w '%{http_code}\n' -H 'cf-connecting-ip: 203.0.113.7' http://127.0.0.1:3000/
ss -tlnp | grep ':3000'
```

The readiness check must report `database` and `redis` as `ok`. The home page must return `200`. `ss` must show `127.0.0.1:3000`, never `0.0.0.0` or `*`.

At startup the app logs one warning that names the settings whose absence switches a feature off (error tracking, crypto payments, GitHub/Google login, Stripe prices). Check that it lists nothing you expect to work:

```bash
journalctl -u anonli --since -10min | grep 'Features are off'
```

### 6. Cloudflare Tunnel

```bash
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt-get update && sudo apt-get install -y cloudflared

cloudflared tunnel login
cloudflared tunnel create anonli
TUNNEL_ID=$(cloudflared tunnel list --name anonli --output json | jq -r '.[0].id')
sudo install -d -m 0755 /etc/cloudflared
sudo install -m 0600 "$HOME/.cloudflared/$TUNNEL_ID.json" /etc/cloudflared/
sed "s/TUNNEL_ID/$TUNNEL_ID/g" /opt/anonli/deploy/vps/cloudflared.yml | sudo tee /etc/cloudflared/config.yml >/dev/null
sudo cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate
sudo cloudflared service install
systemctl status cloudflared --no-pager
```

`cloudflared tunnel login` prints a URL. Open it in a browser and authorize the `anon.li` zone.

### 7. Cut over DNS

This replaces the apex record that pointed at Vercel:

```bash
cloudflared tunnel route dns --overwrite-dns anonli anon.li
curl -s https://anon.li/api/health/ready; echo
rm ~/.cloudflared/cert.pem
```

The tunnel runs on its credentials file alone. `cert.pem` can create and delete tunnels and DNS routes for the zone, so remove it once routing is done; `cloudflared tunnel login` issues a new one when needed. If the route command fails, delete the old `anon.li` A/AAAA/CNAME records in the Cloudflare dashboard and run it again without `--overwrite-dns`. If `www.anon.li` existed, redirect it to `https://anon.li` with a Cloudflare Redirect Rule. Do not route it to the app, because auth is bound to the apex origin.

The mail server keeps calling `https://anon.li`. Do not point it at `127.0.0.1:3000`: requests without `cf-connecting-ip` fail wherever the app needs the client IP.

### 8. Enable the timers

```bash
sudo systemctl link /opt/anonli/deploy/vps/anonli-alert@.service /opt/anonli/deploy/vps/anonli-backup.service
sudo systemctl enable --now /opt/anonli/deploy/vps/anonli-cron-daily.timer /opt/anonli/deploy/vps/anonli-cron-weekly.timer /opt/anonli/deploy/vps/anonli-backup.timer
systemctl list-timers 'anonli-*'
sudo systemctl start anonli-backup.service && ls -l /srv/anonli/backups
sudo systemctl start anonli-cron@daily.service
journalctl -u anonli-cron@daily.service -n 20 --no-pager
```

The manual starts are optional. They catch up on jobs missed while the site was down and prove both paths end to end.

### 9. Restrict PostgreSQL to loopback

Once the app is the only client, stop exposing PostgreSQL. First check for remote clients that still connect:

```bash
sudo ss -tnp state established '( sport = :5432 )'
sudo -u postgres psql -c "ALTER SYSTEM SET listen_addresses = 'localhost'"
sudo systemctl restart postgresql
ss -tlnp | grep ':5432'
```

For access from a workstation afterwards, use an SSH tunnel: `ssh -N -L 5433:127.0.0.1:5432 deploy@<vps>`. If PostgreSQL runs in a container instead, publish its port as `127.0.0.1:5432:5432`.

### 10. Limit log retention

The privacy policy promises that logs are deleted after 7 days, and journald keeps them until they fill a disk quota unless told otherwise. Check what is configured, then install the limit:

```bash
systemd-analyze cat-config systemd/journald.conf | grep -v '^#'
sudo install -D -m 0644 /opt/anonli/deploy/vps/journald-retention.conf /etc/systemd/journald.conf.d/anonli.conf
sudo systemctl restart systemd-journald
journalctl --list-boots; journalctl --disk-usage
```

This applies to every log in the journal, including SSH logins, and deletes entries older than six days. It is a copy, so repeat the `install` if the file in the repository changes. Two other places can keep logs longer: `/var/log/syslog` if rsyslog is installed, and the mail server's container, whose Docker `local` driver rotates by size. Set that container's log driver to `journald` to bring it under the same limit.

### 11. Retire Vercel

Delete the Vercel project, or at least remove its domain and disconnect Git. Otherwise an unpaused deployment could run the cron schedules a second time against the same database.

## Routine operations

```bash
bash /opt/anonli/deploy/vps/deploy.sh   # pull main and deploy it
journalctl -u anonli -f                 # app logs (JSON lines)
sudo systemctl restart anonli
systemctl list-timers 'anonli-*'
journalctl -u 'anonli-cron@*' --since today
```

A deploy takes several minutes on a small host. Run it inside `tmux` (`sudo apt-get install -y tmux`, then `tmux new -A -s deploy`) so a dropped SSH connection cannot stop it halfway. Reattach with the same command.

Units are linked from the checkout, and every deploy reloads systemd, so changes to existing unit files apply on the next deploy. A **new** unit file must be linked or enabled once, as in steps 5 and 8.

### Alerts

`anonli.service`, every cron job, and the backup start `anonli-alert@.service` when they fail. It posts one line, `<unit> failed on <host>`, to `ALERT_WEBHOOK_URL`, at most three times an hour per unit. **Choose a destination and set that variable in `/etc/anonli/anonli.env`**; until then a failure is only noted in the journal. Any service that accepts a plain-text POST works, for example an [ntfy](https://ntfy.sh) topic with an unguessable name. Test it with:

```bash
sudo systemctl start anonli-alert@test.service && journalctl -u anonli-alert@test.service -n 5 --no-pager
```

These alerts come from the host itself, so they cannot report that the host or the tunnel is down, and older systemd versions stay silent while a crashing app keeps being restarted. Point an external uptime monitor at `https://anon.li/api/health/ready`, which answers 503 and names the dependency when PostgreSQL or Redis is down.

### Roll back

Roll back to an earlier copy. Migrations stay applied, so only roll back across schema changes that are backward compatible:

```bash
ls /srv/anonli/releases
ln -sfn /srv/anonli/releases/<release> /srv/anonli/current && sudo systemctl restart anonli
```

## Backups

`anonli-backup.timer` dumps the database every day at 00:15 UTC as `<UTC time>-daily.dump`, before the cron jobs delete expired data. Every deploy adds `<release>.dump`, taken before its build, so writes made during the build and migration are not in it. Each run deletes dumps older than 29 days, because the privacy policy allows backups 30 days; that only holds while the timer is enabled. Check the space they take with `du -sh /srv/anonli/backups`.

**Open step: these dumps are on the same disk as the database.** Losing the host loses both. Until one of these exists, there is no disaster recovery:

- a provider snapshot schedule for the VPS that keeps nothing longer than 30 days, or
- a copy of `/srv/anonli/backups` on another host or in a bucket with a 30-day expiry. Encrypt it before it leaves the host, with a key that is not stored only here: a dump holds email addresses, alias routing, and wrapped vault keys.

Record the choice here. The keys in `/etc/anonli/anonli.env` are not in the dump and need their own copy; without them, parts of a restored database cannot be decrypted.

### Test a restore

Do this once after setup and then every few months. It does not touch the live database:

```bash
sudo -u postgres createdb -T template0 anonli_restore_test
sudo -u postgres pg_restore --no-owner --single-transaction --dbname=anonli_restore_test < "$(ls /srv/anonli/backups/*.dump | tail -n 1)"
sudo -u postgres psql -d anonli_restore_test -c 'SELECT count(*), max("createdAt") FROM users'
sudo -u postgres dropdb anonli_restore_test
```

### Restore

This discards everything written since the dump. `<app role>` is the user in `DATABASE_URL`.

1. Stop the app **and** the mail server (`docker compose stop` in its checkout), which uses the same database. Sending servers keep retrying mail in the meantime.

   ```bash
   sudo systemctl stop anonli-cron-daily.timer anonli-cron-weekly.timer anonli-backup.timer anonli
   ```

2. Move the damaged database aside and restore into a new one. Restoring over the old one would leave behind any tables that the failed migration created, and the next deploy would stop on them.

   ```bash
   sudo -u postgres psql -c 'ALTER DATABASE "<database>" RENAME TO "<database>_damaged"'
   sudo -u postgres createdb -T template0 -O <app role> <database>
   sudo -u postgres pg_restore --no-owner --role=<app role> --single-transaction --dbname=<database> < /srv/anonli/backups/<dump>
   ```

   `--role` makes the app own its tables. If the mail server connects as a different role, repeat that role's grants. `--single-transaction` stops at the first error and leaves the new database empty. The dump is fed on stdin because `/srv/anonli/backups` is readable only by `deploy`.

3. Point `current` at the code that matches the dump. For `<release>.dump` that is the release **before** `<release>`, because the dump was taken before its migrations; for a daily dump, the release that was live then. Only the newest few releases are kept: if that one is gone, leave `current` alone and run `bash /opt/anonli/deploy/vps/deploy.sh` instead of the commands below. It migrates the restored database to the newest code and starts the app.

   ```bash
   ls /srv/anonli/releases
   ln -sfn /srv/anonli/releases/<matching release> /srv/anonli/current
   sudo systemctl start anonli
   curl -s http://127.0.0.1:3000/api/health/ready; echo
   ```

4. Start the mail server and the three timers again. Once everything works, delete the damaged copy within 30 days: `sudo -u postgres dropdb '<database>_damaged'`.

## Troubleshooting

- **Build OOM-killed.** Add swap (step 2).
- **`pg_dump` version mismatch.** Install the matching client (step 1).
- **A daily sub-job reports status 524 or is blocked by Cloudflare.** The aggregator is dispatching through `https://anon.li` instead of loopback. `systemctl show anonli -p Environment` must list `CRON_DISPATCH_ORIGIN=http://127.0.0.1:3000`, and `/etc/anonli/anonli.env` must not override it.
- **A daily sub-job reports `timed out after 270s`.** The job keeps running in the app and is still bounded by its Redis lock. Check its own log lines.
- **502 from Cloudflare.** The app is not running or not ready: `systemctl status anonli` and `journalctl -u anonli -n 100`.
