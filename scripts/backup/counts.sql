-- One line per table: schema.table and its exact number of rows. Names and counts only.
select n.nspname || '.' || c.relname || ' ' ||
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r' and (n.nspname in ('public', 'aria_tenant', 'supabase_migrations')
  or (n.nspname = 'auth' and c.relname in ('users', 'identities')) or (n.nspname = 'storage' and c.relname in ('buckets', 'objects')))
order by 1;
