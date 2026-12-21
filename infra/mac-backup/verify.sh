#!/bin/bash
set -euo pipefail
cd "$HOME/Library/Application Support/PortfolioBackups"
snapshot=${1:?Pass a snapshot path}
# Only restore trusted, authenticated archives. Neither network nor host mounts.
for name in bakery-prod platform-prod bakery-stage platform-stage; do
  id=$(docker run --rm -d --network none --tmpfs /var/lib/postgresql/data --tmpfs /restore \
    -e POSTGRES_USER=restore_admin -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16-alpine)
  trap 'docker stop "$id" >/dev/null' EXIT
  ./archive open < "$snapshot" | docker exec -i "$id" tar -xzf - -C /restore
  docker exec "$id" sh -ec '
    cd /restore
    sha256sum -c SHA256SUMS >/dev/null
    for i in $(seq 1 40); do
      pg_isready -h 127.0.0.1 -U restore_admin >/dev/null && break
      sleep 1
    done
    sed -E "s/ GRANTED BY [a-zA-Z_0-9]+;/;/" "$1.roles" > roles.sql
    psql -X -U restore_admin -v ON_ERROR_STOP=1 -f roles.sql >/dev/null 2>restore-error || { grep -Eo "ERROR:  [a-zA-Z ]+" restore-error; exit 1; }
    pg_restore --exit-on-error -U restore_admin -d restore_admin "$1.dump" 2>restore-error || { grep -Eo "ERROR:  [a-zA-Z ]+" restore-error; exit 1; }
    psql -XAt -U restore_admin -c "SELECT count(*) FROM pg_stat_user_tables"
  ' sh "$name" | sed "s/^/$name restored tables /"
  docker stop "$id" >/dev/null
  trap - EXIT
done
