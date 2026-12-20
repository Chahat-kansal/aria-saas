-- DDL-PACK-PARITY · 14 · PARITY-8 P5 (C14) — mini-app saved records in their own table (SCALE PATH)
-- PROPOSED. NOT APPLIED. Written by the PARITY-7+8 run (21 Dec 2026); RULE 10a — Claude applies after founder yes.
--
-- NOTHING IS BLOCKED ON THIS. PARITY-8 ships mini-app storage WITHOUT new schema: entries live on the
-- app's own artifact head (aria_task_outputs.data_snapshot.kv, compare-and-swap on data_snapshot.kv_rev —
-- src/lib/artifacts/mini-app/kv.ts), capped at 1,000 entries / 600 KB per app with a plain "download as
-- CSV and start a new log" message at the cap. That covers a daily fridge log for ~16 months at 2 checks a
-- day. This table is the upgrade for a busy waste or delivery log that outgrows the cap, and gives
-- per-row reads instead of rewriting one JSON document per save.
--
-- REUSE CHECK (live 21 Dec 2026): no kv / records table exists (searched %kv%, %mini_app%, %app_storage%,
-- %record%). aria_custom_features (C-G) holds feature PLANS, not data rows.
-- SHAPE: append-only by design (a temperature or waste log is a compliance record) — no update/delete
--   grants to authenticated; service role only, like every artifact table. One row per saved entry.
-- PERSONAL DATA: an entry may hold a staff first name typed into a "Checked by" field (owner-entered).
--   Retention follows the business (on delete cascade); the PARITY-15 retention job can sweep by created_at.
-- ROLLBACK: drop table public.aria_mini_app_records;

begin;

create table if not exists public.aria_mini_app_records (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses(id) on delete cascade,
  app_id       uuid not null references public.aria_task_outputs(id) on delete cascade,
  entry_key    text not null check (entry_key ~ '^(log:[a-z0-9]{4,40}|state)$'),
  value        jsonb not null check (jsonb_typeof(value) = 'object' and octet_length(value::text) <= 8192),
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (app_id, entry_key)
);

create index if not exists aria_mini_app_records_app_created_idx on public.aria_mini_app_records (business_id, app_id, created_at desc);

alter table public.aria_mini_app_records enable row level security;
-- No policies for anon/authenticated: reads and writes go through /api/aria/mini-apps/<id>/kv with
-- supabaseAdmin after the owner's business is resolved server-side (same model as aria_artifact_versions).
revoke all on public.aria_mini_app_records from anon, authenticated;

commit;

-- VERIFY (RULE 10):
-- select table_name from information_schema.tables where table_schema='public' and table_name='aria_mini_app_records';  -- 1 row
-- select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid='public.aria_mini_app_records'::regclass;
