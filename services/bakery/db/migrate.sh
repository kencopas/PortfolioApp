#!/bin/sh
set -eu
cd "$(dirname "$0")"
# One transaction and migration lock for the entire upgrade.
{
  echo 'BEGIN; SELECT pg_advisory_xact_lock(842713);'
  echo 'CREATE TABLE IF NOT EXISTS public.bakery_migrations (version text PRIMARY KEY, applied_at timestamptz DEFAULT now());'
  for file in [0-9]*.sql; do
    echo "SELECT NOT EXISTS (SELECT FROM public.bakery_migrations WHERE version='$file') AS apply"
    printf '\\gset\n\\if :apply\n\\i %s\n' "$file"
    echo "INSERT INTO public.bakery_migrations(version) VALUES ('$file');"
    printf '\\endif\n'
  done
  echo 'COMMIT;'
} | psql -X -v ON_ERROR_STOP=1
