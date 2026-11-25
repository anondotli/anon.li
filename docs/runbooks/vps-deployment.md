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
| `/srv/anonli/releases/<UTC time>-<sha>/` | Built copies; the newest three are kept |
| `/srv/anonli/current` | Symlink to the live copy |
| `/srv/anonli/backups/*.dump` | Pre-migration database dumps; the newest ten are kept |
| `/etc/anonli/anonli.env` | Production environment, root-only (`0600`) |

`deploy/vps/deploy.sh` does the following:

1. Pulls the checkout.
2. Extracts a clean copy into a new release directory and dumps the database. The dump comes first, so a wrong `DATABASE_URL` fails within seconds rather than after a build.
3. Runs `bun install` and `bun run build` in the new directory, then `prisma migrate deploy`. The live app keeps serving the previous copy throughout.
4. Repoints `current` and restarts the app.

Each build step runs in a transient systemd unit. That unit loads `/etc/anonli/anonli.env` the same way the service does, caps the step's RAM, and gives it idle I/O priority, so PostgreSQL and the mail server stay responsive. If the app does not answer `/api/health/ready` within about 90 seconds, the script restores the previous copy. Migrations are not reverted.

| File in `deploy/vps/` | Role |
| --- | --- |
| `anonli.service` | Next.js server: loopback, sandboxed, memory-capped |
| `anonli-cron@.service`, `anonli-cron-*.timer`, `cron.sh` | Cron schedules; see [cron operations](../cron-operations.md) |
| `deploy.sh`, `backup-db.sh` | Deploys and the pre-migration dump |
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

- `DATABASE_URL`: point the host at `127.0.0.1`. Loopback connects without TLS (`lib/infra/database-ssl.ts`). If `pg_hba.conf` only allows TLS, append `?sslmode=require`.
- `NEXT_PUBLIC_APP_URL="https://anon.li"`.
- `TRUSTED_PROXY_PROVIDER="cloudflare"`.
- No `VERCEL*` lines. `VERCEL=1` would make the app read client IPs from a header that does not exist here, and the deploy refuses to run while any are present.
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

### 8. Enable the cron timers

```bash
sudo systemctl enable --now /opt/anonli/deploy/vps/anonli-cron-daily.timer /opt/anonli/deploy/vps/anonli-cron-weekly.timer
systemctl list-timers 'anonli-*'
sudo systemctl start anonli-cron@daily.service
journalctl -u anonli-cron@daily.service -n 20 --no-pager
```

The manual start is optional. It catches up on jobs missed while the site was down and proves the cron path end to end.

### 9. Restrict PostgreSQL to loopback

Once the app is the only client, stop exposing PostgreSQL. First check for remote clients that still connect:

```bash
sudo ss -tnp state established '( sport = :5432 )'
sudo -u postgres psql -c "ALTER SYSTEM SET listen_addresses = 'localhost'"
sudo systemctl restart postgresql
ss -tlnp | grep ':5432'
```

For access from a workstation afterwards, use an SSH tunnel: `ssh -N -L 5433:127.0.0.1:5432 deploy@<vps>`. If PostgreSQL runs in a container instead, publish its port as `127.0.0.1:5432:5432`.

### 10. Retire Vercel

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

Roll back to an earlier copy. Migrations stay applied, so only roll back across schema changes that are backward compatible:

```bash
ls /srv/anonli/releases
ln -sfn /srv/anonli/releases/<release> /srv/anonli/current && sudo systemctl restart anonli
```

Restore a pre-migration dump. Stop the app first; this overwrites data written since the dump:

```bash
sudo systemctl stop anonli
sudo -u postgres pg_restore --clean --if-exists --no-owner --dbname=<database> < /srv/anonli/backups/<release>.dump
```

The dump is fed on stdin because `/srv/anonli/backups` is readable only by `deploy`.

## Troubleshooting

- **Build OOM-killed.** Add swap (step 2).
- **`pg_dump` version mismatch.** Install the matching client (step 1).
- **A daily sub-job reports status 524.** The aggregator dispatches sub-jobs through `https://anon.li`, and Cloudflare closes origin responses after 100 seconds. The job keeps running in the app and is still bounded by its Redis lock. Check its own log lines.
- **Cron sub-jobs blocked by Cloudflare.** If Bot Fight Mode or a WAF rule challenges the host's own requests to `/api/cron/*`, add a WAF skip rule for that path. Requests without a valid `CRON_SECRET` are rejected by the app anyway.
- **502 from Cloudflare.** The app is not running or not ready: `systemctl status anonli` and `journalctl -u anonli -n 100`.
