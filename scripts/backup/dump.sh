#!/usr/bin/env bash
# The official Supabase dump, as its backup-and-restore page gives it, plus the migration history. Reads only.
set -euo pipefail
mkdir -p out && cd out
q() { psql "$BACKUP_DB_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
q -At -f ../scripts/backup/counts.sql > counts-before.txt
supabase db dump --remote="$BACKUP_DB_URL" -f roles.sql --role-only
supabase db dump --remote="$BACKUP_DB_URL" -f schema.sql
supabase db dump --remote="$BACKUP_DB_URL" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
supabase db dump --remote="$BACKUP_DB_URL" -f history_schema.sql --schema supabase_migrations
supabase db dump --remote="$BACKUP_DB_URL" -f history_data.sql --use-copy --data-only --schema supabase_migrations
# The rules on uploaded files belong to a schema the dump leaves out, so they are written down here.
q -At -c "select format('create policy %I on storage.%I as %s for %s to %s%s%s;', policyname, tablename, permissive, cmd, array_to_string(array(select quote_ident(r) from unnest(roles) r), ', '), coalesce(' using (' || qual || ')', ''), coalesce(' with check (' || with_check || ')', '')) from pg_policies where schemaname = 'storage' order by 1" > storage_policies.sql
q -At -f ../scripts/backup/counts.sql > counts-after.txt
for f in schema.sql data.sql history_data.sql; do [ -s "$f" ] || { echo "$f is empty. Stopping."; exit 1; }; done
echo "Copied $(wc -l < counts-before.txt) tables, $(du -sh . | cut -f1)."
