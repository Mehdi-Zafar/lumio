# Running Lumio in production

Everything runs on one Linux machine with Docker: the website and API, Postgres, Redis, LiveKit (media), the recorder,
file storage, and Caddy, which obtains certificates and forwards traffic. The files are in `deploy/`.

## What you need

- A Linux server with a public IPv4 address, Docker Engine and the Compose plugin (2.24 or later). 4 CPU cores and 8 GB of
  memory are a starting point for small meetings. Each recording needs another 2 to 4 cores while it runs.
- Four names pointing at that address: `example.com` for the app, and `rtc.`, `turn.` and `files.` below it.
- These ports open to the internet:

| Port | Use |
|---|---|
| 80/tcp | Certificates, and redirects to HTTPS |
| 443/tcp, 443/udp | Website, API, signalling, and TURN over TLS |
| 7882/udp | Audio and video |
| 7881/tcp | Audio and video when UDP is blocked |
| 3478/udp | TURN over UDP |

People on networks that allow only HTTPS still connect: their media goes through TURN over TLS on port 443.

## Install

```sh
git clone <this repository> lumio && cd lumio/deploy
./init.sh example.com you@example.com   # writes deploy/.env with fresh secrets
docker compose up -d --build
docker compose ps                       # migrate shows "Exited (0)"; api becomes "healthy"
```

Open `https://example.com`, create an account and start a meeting. Optional features (mail, notifications, Google sign-in,
captions) are switched on by filling in `deploy/.env` and running `docker compose up -d` again. For captions use
`docker compose --profile ai up -d`.

If the media connection fails while the website works, check 7882/udp and that the server finds its public address:
`docker compose logs livekit | grep -i "ip"`. To set it by hand, add `RTC_ADDRESS="node_ip: 203.0.113.7"` to `.env`.

The stack uses the private range 10.213.77.0/24 inside Docker. If that clashes with your network, set `INTERNAL_SUBNET`,
`INTERNAL_RANGE` and `LIVEKIT_INTERNAL_IP` in `.env` (see the end of `compose.yml`).

## Check the installation

From a checkout with `pnpm install` done, on any computer:

```sh
pnpm --filter @lumio/web exec playwright install chromium
E2E_BASE_URL=https://example.com pnpm e2e --project=chromium production.spec.ts recording.spec.ts
```

This makes a call that may use nothing but port 443, records and plays back a meeting, and checks that internal addresses are not
reachable. It creates a few accounts and meetings on the server.

For the load on the API, set `AUTH_RATE_LIMIT_SCALE=100` in `.env`, run `docker compose up -d`, then
`node deploy/load/api.mjs https://example.com 50`. Remove the setting afterwards. This does not measure audio and video; use
LiveKit's own `lk load-test` for that.

To try the stack on your own computer first, use `./init.sh lumio.localhost you@example.com` and add these to `.env`:

```sh
CADDY_GLOBAL="local_certs"            # its own certificates; the browser will warn
RTC_ADDRESS="node_ip: 127.0.0.1"
RTC_UDP_PORT=7892                     # only if the development stack is running too
RTC_TCP_PORT=7891
```

The checks above then also need `E2E_IGNORE_HTTPS_ERRORS=true`.

## Update

```sh
./backup.sh
git pull
docker compose up -d --build
```

Migrations run before the new API starts. To go back to an older version after a migration, restore the backup.

## Back up and restore

`./backup.sh` saves the database, sign-in sessions and `.env` to `deploy/backups/`; `--files` adds chat files and recordings.
Run it daily from cron and copy the result to another machine. The backups contain secrets and private messages, so encrypt
them.

```sh
# Restore into a stopped app. This replaces what is in the database now.
docker compose stop api agent
docker compose exec -T postgres pg_restore -U lumio -d lumio --clean --if-exists < backups/<time>/database.dump
docker compose exec -T s3 tar -C /data -xf - < backups/<time>/files.tar   # if you saved files; then: docker compose restart s3
docker compose up -d
```

People sign in again if the sessions in `redis.rdb` are not restored; nothing else is lost.

## Security notes

- Only the ports above are published. Postgres, Redis, the LiveKit admin API and storage writes stay inside the stack.
- Traffic is encrypted with TLS, and media with DTLS-SRTP. **Encryption at rest is yours to provide:** put Docker's data folder on
  an encrypted disk, or choose encrypted volumes at your provider.
- `deploy/.env` holds every secret. Changing `BETTER_AUTH_SECRET` signs everyone out. Changing the LiveKit key ends running calls.
- The API trusts the address its proxy reports, for rate limits. Never publish port 3001 directly.
- If you put another proxy or CDN in front, Caddy must be told to trust it, or every visitor shares one rate limit.

## Other S3 storage

Set `S3_ENDPOINT`, `S3_EGRESS_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_BUCKET` and `S3_FORCE_PATH_STYLE` in a
`compose.override.yml` for the `api` service, and set `FILES_DOMAIN` to the host browsers download from, because the content
security policy names it. Keep the bucket private.

## Larger installations

Give the recorder, the agent and speech-to-text their own machines first; they are what uses the CPU. LiveKit spreads meetings
over several nodes through Redis, but one meeting stays on one node. Several API instances can run behind the proxy.

## Desktop app

```sh
LUMIO_BUILD_SERVER_URL=https://example.com \
LUMIO_BUILD_UPDATE_URL=https://downloads.example.com/lumio \
pnpm --filter @lumio/desktop package:win      # on Windows; package:mac on a Mac
```

Upload the files from `apps/desktop/release` to the update address. Sign the installers (see the variables in
`apps/desktop/electron-builder.config.mjs`): unsigned ones trigger a Windows warning, and macOS will not update them.
