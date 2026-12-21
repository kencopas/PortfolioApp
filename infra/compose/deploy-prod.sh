#!/bin/sh
set -eu
export TAG="${1:?missing release tag}"
case "$2" in
  deploy-prod) set -- ;;
  deploy-bakery-prod) set -- bakery kitchen worker backup ;;
  *) exit 2 ;;
esac

compose() {
  docker compose --env-file infra/env/.env.prod --env-file "$HOME/velvet-paw-prod/.env" \
    -f infra/compose/docker-compose.prod.yml -f infra/compose/bakery.prod.yml "$@"
}

# Serialize the backup, migration and switch across both production targets.
exec 9>"$HOME/velvet-paw-prod/deploy.lock"
flock -n 9 || { echo "Another production deployment is running" >&2; exit 1; }
compose config --quiet
if [ "$#" -eq 0 ]; then
  compose pull
else
  compose pull bakery kitchen worker bakery-migrate
fi

# Require an existing production database and a readable recovery point.
compose exec -T backup sh -ec '
  umask 077
  dump="/backups/bakery-predeploy-$(date -u +%Y%m%dT%H%M%SZ).dump"
  pg_dump -Fc -f "$dump"
  pg_restore --list "$dump" >/dev/null
  echo "Verified backup catalog at $dump"
'
compose run --rm --no-deps bakery-migrate
compose up -d --wait --wait-timeout 180 "$@"
docker exec nginx-prod nginx -t
docker exec nginx-prod nginx -s reload
compose ps bakery kitchen worker backup
