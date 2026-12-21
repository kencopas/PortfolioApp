#!/bin/sh
set -eu
cd "$(dirname "$0")"
export COMPOSE_PROJECT_NAME="bakery-test-$$"
export BAKERY_DB_PASSWORD="$(openssl rand -hex 24)"
trap 'docker compose down -v' EXIT
docker compose up -d --wait
db() {
  docker compose exec -T -e PGUSER=bakery_owner -e PGDATABASE=bakery db "$@"
}
db sh /migrations/migrate.sh
db sh /migrations/migrate.sh
db psql -X -v ON_ERROR_STOP=1 -f /migrations/test.sql
# Compete for one remaining portion from two independent database sessions.
attempt() {
  db psql -X -v ON_ERROR_STOP=1 -c "BEGIN; SET ROLE bakery_storefront;
    SELECT bakery.request_order('00000000-0000-0000-0000-000000000002',
      '{\"brown-butter\":{\"portions\":1,\"fresh\":false}}','race@example.com',325);
    SELECT pg_sleep(0.3); COMMIT;"
}
attempt & a=$!
attempt & b=$!
wins=0
if wait "$a"; then wins=$((wins+1)); fi
if wait "$b"; then wins=$((wins+1)); fi
test "$wins" -eq 1
test "$(db psql -XAtc "SELECT count(*) FROM bakery.orders WHERE email='race@example.com'")" = 1
db psql -X -v ON_ERROR_STOP=1 -f /migrations/refund-test.sql
db psql -X -v ON_ERROR_STOP=1 -f /migrations/staff-bake-test.sql
db psql -X -v ON_ERROR_STOP=1 -f /migrations/review-test.sql
db psql -X -v ON_ERROR_STOP=1 -f /migrations/pickup-test.sql
db psql -X -v ON_ERROR_STOP=1 -f /migrations/multiple-batches-test.sql
db psql -X -v ON_ERROR_STOP=1 -f /migrations/profile-test.sql
echo 'Bakery database tests passed'
