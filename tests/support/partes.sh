#!/usr/bin/env bash
# Corre las pruebas de navegador en partes a la vez, cada una con su base y su puerto.
set -euo pipefail
cd "$(dirname "$0")/../.."; n="${1:-3}"; bash tests/support/db.sh
sql() { psql -h /tmp -p 55432 -U postgres -q "$@"; }
for i in $(seq 1 "$n"); do sql -d postgres -c "drop database if exists portal_$i with (force)" -c "create database portal_$i template portal"; done
pids=(); for i in $(seq 1 "$n"); do PGDATABASE_TEST="portal_$i" PORT=$((4180 + i)) PARTE="$i/$n" node --test tests/e2e.test.js > "/tmp/e2e-$i.log" 2>&1 & pids+=($!); done
bad=0; for p in "${pids[@]}"; do wait "$p" || bad=1; done
grep -hE '^(not ok|# (pass|fail) )' /tmp/e2e-*.log; exit $bad
