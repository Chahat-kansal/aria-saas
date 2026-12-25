-- Read-only. Produces the input for build-snapshot.ts (see the header there).
select json_build_object(
 'cols', (select json_object_agg(t, cs) from (
    select c.relname t, json_agg(json_build_array(a.attname, format_type(a.atttypid, a.atttypmod), case when a.attnotnull then 1 else 0 end,
      case when a.atthasdef or a.attidentity <> '' then 1 else 0 end, a.attgenerated) order by a.attnum) cs
    from pg_class c join pg_attribute a on a.attrelid = c.oid
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p') and a.attnum > 0 and not a.attisdropped group by 1) x),
 'checks', (select json_agg(json_build_array(conrelid::regclass::text, conname, pg_get_constraintdef(oid))) from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace),
 'fks', (select json_agg(json_build_array(conrelid::regclass::text, conname, confrelid::regclass::text, pg_get_constraintdef(oid))) from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace),
 'uniq', (select json_agg(json_build_array(tablename, indexname, indexdef)) from pg_indexes where schemaname = 'public' and indexdef like 'CREATE UNIQUE%'),
 'fns', (select json_agg(json_build_array(proname, coalesce(proargnames, '{}'), pronargs, pronargdefaults, proargmodes)) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f')
) as s;
