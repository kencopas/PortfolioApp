#!/bin/sh
set -eu
sh db/preview.sh
. ./.env.preview
export VAPID_PUBLIC_KEY DB_payments DB_storefront LOCAL_SIMULATOR=yes
VAPID_PRIVATE_KEY="$VAPID_PRIVATE_KEY" node --env-file=.env.local reconcile.mjs &
worker=$!
DB_operations="$DB_operations" STAFF_CODE="$STAFF_CODE" node admin/server.mjs &
admin=$!
trap 'kill "$worker" "$admin" "$web" 2>/dev/null || true' EXIT
node node_modules/next/dist/bin/next dev --hostname localhost --port 3001 &
web=$!
wait "$web"
