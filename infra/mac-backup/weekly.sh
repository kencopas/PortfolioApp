#!/bin/bash
set -euo pipefail
umask 077
cd "$HOME/Library/Application Support/PortfolioBackups"
mkdir -p snapshots
# Seconds since the latest local Sunday at 03:00, allowing for DST.
days=$(date +%w)
if [[ $days == 0 && $(date +%H) < 03 ]]; then days=7; fi
start=$(date -v-"${days}"d -v3H -v0M -v0S +%s)
if [[ -f last-success && $(stat -f%m last-success) -ge $start ]]; then exit 0; fi
stamp=$(date -u +%Y%m%dT%H%M%SZ)
partial=$(mktemp snapshots/.partial.XXXXXX)
trap 'rm -f "$partial"' EXIT
echo "$stamp starting"
/usr/bin/ssh -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=30 -o ServerAliveCountMax=3 home-server 'bash -se' <<'REMOTE' | ./archive seal > "$partial"
set -euo pipefail
umask 077
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
dump() {
  docker exec "$1" sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$2.dump"
  docker exec -i "$1" pg_restore -l < "$2.dump" >/dev/null
  docker exec "$1" sh -ec 'pg_dumpall -U "$POSTGRES_USER" --roles-only' > "$2.roles"
}
for env in prod stage; do
  dump "portfolioapp-$env-bakery-db-1" "bakery-$env"
  dump "postgres-$env" "platform-$env"
  cp "$HOME/velvet-paw-$env/.env" "bakery-$env.env"
  cp "$HOME/PortfolioApp/infra/env/.env.$env" "platform-$env.env"
done
cp "$HOME/velvet-paw-stage/stage.yml" .
tar -czf district-source.tar.gz -C "$HOME/PortfolioApp/services" district-schemin
docker exec district-schemin-district-schemin-1 tar -czf - -C /app data > district-data.tar.gz
tar -tzf district-data.tar.gz | grep -Fx 'data/schedule.json' >/dev/null
git -C "$HOME/PortfolioApp" rev-parse HEAD > revision
docker ps --format '{{.Names}} {{.Image}}' > images
sha256sum * > SHA256SUMS
tar -czf - .
REMOTE
./archive open < "$partial" | tar -tzf - | grep -Fx './SHA256SUMS' >/dev/null
mv "$partial" "snapshots/$stamp.tgz.gcm"
touch last-success
echo "$stamp verified"
