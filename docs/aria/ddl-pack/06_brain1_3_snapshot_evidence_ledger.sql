-- DDL-PACK-PARITY · 06 · BRAIN-1 + BRAIN-3 (decision D2) — business snapshot + per-turn evidence ledger
-- PROPOSED. NOT APPLIED. Depends on: nothing in this pack (independent of 02–05).
--
-- REUSE CHECK (live, 20 Dec 2026):
--   * business_brain_cache (3 rows: mode, result jsonb, expires_at) — RLS on, NO policies, no unique key,
--     no typed columns. It is a TTL cache of brain results. A snapshot needs one current row per business,
--     a typed last_completed_sale_at (the "was the shop open?" fact) and a staleness watermark — adding
--     those to a generic cache would change its meaning for its existing readers. New table; the old cache
--     stays as it is.
--   * aria_signal_cache / aria_insights_cache / aria_briefings_cache: TTL caches keyed by hash; same reasoning.
--   * No ledger/receipt table exists. autonomy_ledger records autonomous ACTIONS, not tool results.
-- PERSONAL DATA: snapshot = business aggregates (no customer rows). Evidence `result` can contain whatever a
--   tool returned — possibly customer or staff names. Bounded to 256 KB per row; retained 180 days by
--   default (retain_until), or for as long as an artifact version cites it (code keeps retain_until in step);
--   deleted with its thread (incognito → 30 days).
-- WRITES: server only (supabaseAdmin) — the snapshot refresher (off the sale path) and the turn runner.
-- ROLLBACK: drop table public.aria_evidence_ledger; drop table public.aria_business_snapshots;

begin;

create table if not exists public.aria_business_snapshots (
  business_id             uuid primary key references public.businesses(id) on delete cascade,
  schema_version          smallint not null default 1 check (schema_version >= 1),
  facts                   jsonb not null check (jsonb_typeof(facts) = 'object' and octet_length(facts::text) <= 65536),
  last_completed_sale_at  timestamptz,         -- from pos_sales status='completed' (RULE 6); NULL = never traded on Aria POS
  sales_watermark_at      timestamptz,         -- newest sale seen when computed; staleness check
  computed_at             timestamptz not null default now(),
  compute_ms              integer check (compute_ms is null or compute_ms >= 0),
  unknown_fields          text[] not null default '{}'   -- fields that could not be computed honestly (GROUNDING-TEETH)
);
create index if not exists aria_business_snapshots_computed_idx on public.aria_business_snapshots (computed_at);

alter table public.aria_business_snapshots enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_business_snapshots'
                 and policyname='aria_business_snapshots_owner_select') then
    create policy aria_business_snapshots_owner_select on public.aria_business_snapshots
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;

create table if not exists public.aria_evidence_ledger (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references public.businesses(id) on delete cascade,
  conversation_id  uuid references public.aria_conversations(id) on delete cascade,
  turn_id          uuid not null,                -- one Ask Aria turn or one artifact build
  source_id        text not null check (source_id ~ '^[A-Za-z0-9_.:-]{1,64}$'),   -- what the chip shows
  tool_name        text not null check (char_length(tool_name) between 1 and 80),
  params           jsonb not null default '{}'::jsonb check (octet_length(params::text) <= 16384),
  query_text       text check (query_text is null or char_length(query_text) <= 8000),
  result           jsonb not null check (octet_length(result::text) <= 262144),
  result_sha256    text not null check (result_sha256 ~ '^[0-9a-f]{64}$'),
  row_count        integer check (row_count is null or row_count >= 0),
  computed_at      timestamptz not null,
  created_at       timestamptz not null default now(),
  retain_until     timestamptz not null default (now() + interval '180 days'),
  constraint aria_evidence_ledger_turn_source_unique unique (business_id, turn_id, source_id)
);
create index if not exists aria_evidence_ledger_turn_idx on public.aria_evidence_ledger (business_id, turn_id);
create index if not exists aria_evidence_ledger_conversation_idx on public.aria_evidence_ledger (conversation_id) where conversation_id is not null;
create index if not exists aria_evidence_ledger_retain_idx on public.aria_evidence_ledger (retain_until);

alter table public.aria_evidence_ledger enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_evidence_ledger'
                 and policyname='aria_evidence_ledger_owner_select') then
    create policy aria_evidence_ledger_owner_select on public.aria_evidence_ledger
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;

-- Receipts are a record of what a tool returned: no UPDATE by anyone except moving retain_until.
create or replace function public.aria_evidence_ledger_block_update() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if (new.id, new.business_id, new.conversation_id, new.turn_id, new.source_id, new.tool_name, new.params,
      new.query_text, new.result, new.result_sha256, new.row_count, new.computed_at, new.created_at)
     is distinct from
     (old.id, old.business_id, old.conversation_id, old.turn_id, old.source_id, old.tool_name, old.params,
      old.query_text, old.result, old.result_sha256, old.row_count, old.computed_at, old.created_at) then
    raise exception 'aria_evidence_ledger rows are append-only (only retain_until may change)'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists aria_evidence_ledger_no_update on public.aria_evidence_ledger;
create trigger aria_evidence_ledger_no_update before update on public.aria_evidence_ledger
  for each row execute function public.aria_evidence_ledger_block_update();

commit;

-- RULE 10 verification:
--   select table_name from information_schema.tables where table_name in ('aria_business_snapshots','aria_evidence_ledger'); -- 2
--   select tgname from pg_trigger where tgname='aria_evidence_ledger_no_update';                                           -- 1
-- MUTATION CHECK (rolled back, run by Claude-in-chat after apply):
--   begin; insert ... ; update public.aria_evidence_ledger set result='{}' where ...;  -- must raise 23514
--   rollback;
