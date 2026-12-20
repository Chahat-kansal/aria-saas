-- DDL-PACK-PARITY · 11b · PARITY-15 — index for "spend by tag". Run AFTER 11, OUTSIDE a transaction.
-- PROPOSED. NOT APPLIED. aria_ai_calls is written on every model call (21,708 rows on 20 Dec 2026),
-- so the index is built CONCURRENTLY (no write lock). Avoid 7–11am AEST (café peak).
-- If it fails part-way it leaves an INVALID index: check pg_index.indisvalid, drop that index, re-run.
-- ROLLBACK: drop index concurrently if exists public.aria_ai_calls_cost_tag_idx;

create index concurrently if not exists aria_ai_calls_cost_tag_idx
  on public.aria_ai_calls (business_id, cost_tag, created_at desc)
  where cost_tag is not null;

-- RULE 10 verification:
--   select i.indexrelid::regclass, i.indisvalid from pg_index i
--    where i.indexrelid = 'public.aria_ai_calls_cost_tag_idx'::regclass;                  -- valid = true
