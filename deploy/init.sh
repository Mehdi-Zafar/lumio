#!/bin/sh
# Writes deploy/.env with fresh secrets. Refuses to touch an existing one.
#   ./init.sh example.com admin@example.com
set -eu
cd "$(dirname "$0")"
if [ -e .env ]; then
  echo "deploy/.env already exists; not changing it." >&2
  exit 1
fi
if [ $# -ne 2 ]; then
  echo "Usage: ./init.sh <domain> <email for certificate notices>" >&2
  exit 1
fi
secret() { openssl rand -hex 32; }
umask 077
sed \
  -e "s|@DOMAIN@|$1|g" \
  -e "s|@EMAIL@|$2|g" \
  -e "s|@POSTGRES_PASSWORD@|$(secret)|" \
  -e "s|@REDIS_PASSWORD@|$(secret)|" \
  -e "s|@AUTH_SECRET@|$(secret)|" \
  -e "s|@LIVEKIT_KEY@|lk$(openssl rand -hex 8)|" \
  -e "s|@LIVEKIT_SECRET@|$(secret)|" \
  -e "s|@S3_KEY@|$(openssl rand -hex 10)|" \
  -e "s|@S3_SECRET@|$(secret)|" \
  env.template > .env
echo "Wrote deploy/.env. Point these names at this server, then run: docker compose up -d --build"
grep -E '^[A-Z]+_DOMAIN=' .env
