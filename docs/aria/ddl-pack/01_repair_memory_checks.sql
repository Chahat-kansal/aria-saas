-- DDL-PACK-PARITY · 01 · REPAIR — aria_business_memory CHECKs reject what house-rules.ts writes
-- PROPOSED. NOT APPLIED. Founder approves; Claude-in-chat applies via Supabase MCP (RULE 10a);
-- then commit byte-identical as supabase/migrations/<ts>_parity_01_memory_checks.sql.
--
-- LIVE FACTS (project nxfzippunqvqsvkmwtjv, read 20 Dec 2026):
--   aria_business_memory_kind_check        = preference|fact|tried|decision|concern|goal|pattern
--   aria_business_memory_source_type_check = conversation|action_outcome|signal|manual
--   src/lib/aria/house-rules.ts writes kind='house_rule', source_type='owner_stated' (default)
--   src/app/api/onboarding/provision/route.ts:433 writes source_type='onboarding'
--   Rows with kind='house_rule' in production: 0. Every house-rule save so far was rejected.
--   423 rows total → the re-validation scan is trivial; table is not on the sale path.
--
-- WHAT THIS DOES: widens two CHECKs. Every existing row still passes (no data changes).
-- NOT INCLUDED, deliberately: kinds 'business_fact' and 'intent' written by
--   src/lib/aria/ask/memory-writer.ts. That writer ALSO sends a column `source` that does not
--   exist, so its inserts fail on the column before the CHECK is reached. Fix the code first,
--   then decide whether those two kinds should exist or map to 'fact' / 'decision'.
--
-- ROLLBACK (only valid while no row uses a new value):
--   select kind, source_type, count(*) from public.aria_business_memory
--    where kind = 'house_rule' or source_type in ('owner_stated','onboarding') group by 1,2;  -- must be 0
--   then re-run the two ADD CONSTRAINTs below with the old value lists.
--   If rows exist, add the old lists back as NOT VALID instead (keeps old rows, blocks new).

begin;

alter table public.aria_business_memory drop constraint if exists aria_business_memory_kind_check;
alter table public.aria_business_memory add constraint aria_business_memory_kind_check
  check (kind = any (array['preference','fact','tried','decision','concern','goal','pattern','house_rule']::text[]));

alter table public.aria_business_memory drop constraint if exists aria_business_memory_source_type_check;
alter table public.aria_business_memory add constraint aria_business_memory_source_type_check
  check (source_type = any (array['conversation','action_outcome','signal','manual','owner_stated','onboarding']::text[]));

commit;

-- RULE 10 verification (expect 2 rows, each listing the new values):
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid = 'public.aria_business_memory'::regclass
--      and conname in ('aria_business_memory_kind_check','aria_business_memory_source_type_check');
