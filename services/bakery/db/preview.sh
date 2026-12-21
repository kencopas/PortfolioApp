#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
if ! test -e .env.preview; then
  {
    echo "BAKERY_DB_PASSWORD=$(openssl rand -hex 24)"
    for role in storefront operations payments; do
      echo "DB_${role}=postgres://vp_${role}:$(openssl rand -hex 24)@127.0.0.1:55483/bakery"
    done
    echo "STAFF_CODE=$(openssl rand -hex 6)"
  } > .env.preview
fi
if ! grep -q '^VAPID_PUBLIC_KEY=' .env.preview; then
  node -e 'const keys=require("web-push").generateVAPIDKeys(); console.log("VAPID_PUBLIC_KEY="+keys.publicKey+"\nVAPID_PRIVATE_KEY="+keys.privateKey)' >> .env.preview
fi
. ./.env.preview
export BAKERY_DB_PASSWORD
compose() { docker compose -p velvet-paw-preview -f db/compose.yaml -f db/preview.yaml "$@"; }
db() { compose exec -T -e PGUSER=bakery_owner -e PGDATABASE=bakery db "$@"; }
compose up -d --wait
db sh /migrations/migrate.sh
for role in storefront operations payments; do
  url=$(grep "^DB_${role}=" .env.preview)
  password=${url#*vp_${role}:}
  password=${password%%@*}
  db psql -X -v ON_ERROR_STOP=1 <<SQL
SELECT NOT EXISTS(SELECT FROM pg_roles WHERE rolname='vp_$role') AS create_login
\gset
\if :create_login
CREATE ROLE vp_$role LOGIN PASSWORD '$password' IN ROLE bakery_$role;
\endif
SQL
done
db psql -X -v ON_ERROR_STOP=1 -f /migrations/fixtures.sql
printf '%s\n' "$STAFF_CODE" > .env.staff-code
