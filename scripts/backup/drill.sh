#!/usr/bin/env bash
# Rebuilds the copy in a throwaway database on this machine and compares every table's row count. A copy that cannot be restored is not a backup.
set -euo pipefail
cd out
case "$DRILL_DB_URL" in *@localhost:*) ;; *) echo "The drill only ever runs on this machine."; exit 1;; esac
d() { psql "$DRILL_DB_URL" -X -q "$@" > /dev/null; }
# The throwaway database already has Supabase's own roles, so a role that exists is fine. Everything after must succeed.
d -f roles.sql 2> roles.log || true
d -v ON_ERROR_STOP=1 -f schema.sql
d -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -f data.sql
d -v ON_ERROR_STOP=1 -f history_schema.sql
d -v ON_ERROR_STOP=1 -f history_data.sql
psql "$DRILL_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f ../scripts/backup/counts.sql > counts-restored.txt
node ../scripts/backup/compare.mjs counts-before.txt counts-after.txt counts-restored.txt
