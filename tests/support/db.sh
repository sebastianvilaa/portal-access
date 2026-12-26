#!/usr/bin/env bash
# Postgres descartable en el puerto 55432 con la migración real y datos ficticios.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
bin="${PGBIN:-/usr/lib/postgresql/16/bin}"; dir="${TESTDB:-/tmp/portal-testdb}"
run() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$1"; else bash -c "$1"; fi; }
if ! run "$bin/pg_ctl -D $dir status" >/dev/null 2>&1; then
  mkdir -p "$dir"; [ "$(id -u)" = 0 ] && chown postgres "$dir"; chmod 700 "$dir"
  [ -f "$dir/PG_VERSION" ] || run "$bin/initdb -D $dir -A trust -U postgres" >/dev/null
  run "$bin/pg_ctl -D $dir -w -o '-p 55432 -k /tmp' -l $dir/log start" >/dev/null
fi
sql() { psql -h /tmp -p 55432 -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
for d in $(psql -h /tmp -p 55432 -U postgres -d postgres -Atc "select datname from pg_database where datname ~ '^portal_[0-9]+$'"); do sql -d postgres -c "drop database $d with (force)"; done
sql -d postgres -c "drop database if exists portal with (force)" -c "create database portal"
sql -d postgres -c "drop role if exists anon" -c "drop role if exists authenticated" -c "drop role if exists service_role"
sql -d portal -f "$root/tests/support/supabase-stub.sql"
# Los *_cron dependen de extensiones que solo están en Supabase.
for m in "$root"/supabase/migrations/*.sql; do [[ $m == *_cron.sql ]] && continue; sql -d portal -1 -f "$m"; done
sql -d portal -f "$root/tests/support/fixtures.sql"
