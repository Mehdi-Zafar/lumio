#!/bin/sh
# Saves the database, sign-in sessions and settings to deploy/backups/<time>. Files and recordings are only
# included with --files, since they can be very large. Restoring is described in docs/deployment.md.
set -eu
cd "$(dirname "$0")"
umask 077
target="backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$target"
# Each part gets a temporary name first, so one that failed half way never looks like a backup.
docker compose exec -T postgres pg_dump -U lumio -Fc lumio > "$target/database.partial"
mv "$target/database.partial" "$target/database.dump"
docker compose exec -T redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning --rdb /tmp/backup.rdb >/dev/null && cat /tmp/backup.rdb && rm /tmp/backup.rdb' > "$target/redis.partial"
mv "$target/redis.partial" "$target/redis.rdb"
cp .env "$target/env"
if [ "${1:-}" = "--files" ]; then
  docker compose exec -T s3 tar -C /data -cf - . > "$target/files.partial"
  mv "$target/files.partial" "$target/files.tar"
fi
echo "Saved to deploy/$target"
du -h "$target"/*
