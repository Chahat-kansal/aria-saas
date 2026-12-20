-- DDL-PACK-PARITY · 11 · PARITY-15 (P3, P6, A18) — retention settings, data export, AI cost tag + sub-cent cost
-- PROPOSED. NOT APPLIED. Depends on 03 (aria_privacy_settings), 04, 06, 08, 10 (purge targets).
-- The cost-tag INDEX is in 11b (CREATE INDEX CONCURRENTLY cannot run inside a transaction).
--
-- LIVE FACTS (20 Dec 2026):
--   * aria_ai_calls: 21,708 rows, written on every model call. cost_usd_cents INTEGER → sub-cent calls
--     stored as 0 (RUN-PARITY-15A: 486 of Sip's 629 calls in 30 days). No tag column.
--     Adding NULLABLE columns with no default is metadata-only — no rewrite, no long lock.
--     cost_usd_cents is KEPT and still written (RULE 0; existing readers and RULE 11 depend on it).
--   * aria_ai_calls already has FOUR identical indexes on (business_id, created_at DESC):
--     aria_ai_calls_by_business, idx_aria_ai_calls_business_date, idx_aria_ai_calls_business_created,
--     idx_aria_ai_calls_biz_created. Each slows every insert. Not dropped here (RULE 0 / drop needs a yes).
--   * No retention or export table exists. aria-exports private bucket exists (reused for exports).
-- PERSONAL DATA: an export bundle contains everything the business holds, including customer and staff
--   data → private bucket, signed URL only, expires in 7 days, then the row and file are removed.
-- ROLLBACK: drop function aria_retention_purge(integer); drop table aria_data_exports;
--   alter table aria_privacy_settings drop the 3 retention columns;
--   alter table aria_ai_calls drop column cost_tag, drop column cost_usd_micros (only before writers use them).

begin;

-- ── A18: spend by tag, and honest sub-cent cost ──
alter table public.aria_ai_calls add column if not exists cost_tag        text;
alter table public.aria_ai_calls add column if not exists cost_usd_micros bigint;   -- 1 US$ = 1,000,000; NULL = unknown, never 0-by-default

do $$ begin
  if not exists (select 1 from pg_constraint where conname='aria_ai_calls_cost_tag_check'
                 and conrelid='public.aria_ai_calls'::regclass) then
    alter table public.aria_ai_calls add constraint aria_ai_calls_cost_tag_check
      check (cost_tag is null or cost_tag ~ '^[a-z0-9][a-z0-9_:.-]{0,63}$') not valid;   -- all rows NULL today
  end if;
  if not exists (select 1 from pg_constraint where conname='aria_ai_calls_cost_micros_check'
                 and conrelid='public.aria_ai_calls'::regclass) then
    alter table public.aria_ai_calls add constraint aria_ai_calls_cost_micros_check
      check (cost_usd_micros is null or cost_usd_micros >= 0) not valid;
  end if;
end $$;
-- Validate later, off-peak (rows are all NULL, so it passes; it only takes SHARE UPDATE EXCLUSIVE):
--   alter table public.aria_ai_calls validate constraint aria_ai_calls_cost_tag_check;
--   alter table public.aria_ai_calls validate constraint aria_ai_calls_cost_micros_check;

-- ── P6: retention choices (one row per business, created in 03) ──
alter table public.aria_privacy_settings add column if not exists chat_retention_days     smallint;  -- NULL = keep
alter table public.aria_privacy_settings add column if not exists files_retention_days    smallint;  -- NULL = keep
alter table public.aria_privacy_settings add column if not exists evidence_retention_days smallint not null default 180;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='aria_privacy_settings_retention_choices'
                 and conrelid='public.aria_privacy_settings'::regclass) then
    alter table public.aria_privacy_settings add constraint aria_privacy_settings_retention_choices check (
      (chat_retention_days  is null or chat_retention_days  in (30, 90, 180, 365, 730)) and
      (files_retention_days is null or files_retention_days in (30, 90, 180, 365, 730)) and
      evidence_retention_days in (30, 90, 180, 365, 730));
  end if;
end $$;

-- ── P6: "download everything" ──
create table if not exists public.aria_data_exports (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  requested_by  uuid not null references auth.users(id),
  status        text not null default 'queued' check (status in ('queued','building','ready','failed','expired')),
  scope         text[] not null default array['all']::text[],
  storage_bucket text check (storage_bucket is null or storage_bucket = 'aria-exports'),
  storage_path  text check (storage_path is null or split_part(storage_path, '/', 1) = business_id::text),
  size_bytes    bigint check (size_bytes is null or size_bytes > 0),
  error_message text,
  requested_at  timestamptz not null default now(),
  completed_at  timestamptz,
  expires_at    timestamptz not null default (now() + interval '7 days'),
  check (status <> 'ready' or (storage_path is not null and completed_at is not null))
);
create index if not exists aria_data_exports_business_idx on public.aria_data_exports (business_id, requested_at desc);

alter table public.aria_data_exports enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_data_exports'
                 and policyname='aria_data_exports_owner_select') then
    create policy aria_data_exports_owner_select on public.aria_data_exports
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;

-- ── Retention purge (database rows only). Storage objects (aria-files, aria-exports) are removed by the
--    cron's code BEFORE it calls this, via the Storage API; this function never orphans a file silently
--    because it does not touch aria_tenant_files or aria_data_exports rows. Logs ids only. ──
create or replace function public.aria_retention_purge(p_limit integer default 1000)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := greatest(1, least(p_limit, 10000));
  n_chat integer := 0; n_evidence integer := 0; n_shares integer := 0; n_firings integer := 0;
begin
  -- owner-chosen chat retention (pinned threads are kept; incognito has its own 30-day purge)
  with doomed as (
    select c.id, c.business_id from public.aria_conversations c
      join public.aria_privacy_settings s on s.business_id = c.business_id
     where s.chat_retention_days is not null and not c.is_incognito and c.pinned_at is null
       and coalesce(c.last_message_at, c.created_at) < now() - make_interval(days => s.chat_retention_days)
     limit lim
  ), gone as (delete from public.aria_conversations c using doomed d where c.id = d.id returning c.id, c.business_id)
  insert into public.deletion_audit_log (table_name, row_id, action, performed_at, business_id, reason)
  select 'aria_conversations', id, 'retention_purge', now(), business_id, 'chat_retention' from gone;
  get diagnostics n_chat = row_count;

  -- evidence past retain_until, unless an artifact version still cites the turn
  delete from public.aria_evidence_ledger e
   where e.id in (select e2.id from public.aria_evidence_ledger e2
                   where e2.retain_until < now()
                     and not exists (select 1 from public.aria_artifact_versions v
                                      where v.business_id = e2.business_id and v.evidence_turn_id = e2.turn_id)
                   limit lim);
  get diagnostics n_evidence = row_count;

  -- shares revoked or expired more than 90 days ago (invitee emails go with them)
  delete from public.aria_shares sh
   where sh.id in (select s2.id from public.aria_shares s2
                    where coalesce(s2.revoked_at, s2.expires_at) < now() - interval '90 days' limit lim);
  get diagnostics n_shares = row_count;

  -- rule firings older than 2 years
  delete from public.aria_rule_firings f
   where f.id in (select f2.id from public.aria_rule_firings f2 where f2.created_at < now() - interval '2 years' limit lim);
  get diagnostics n_firings = row_count;

  return jsonb_build_object('conversations', n_chat, 'evidence', n_evidence, 'shares', n_shares, 'rule_firings', n_firings);
end $$;

revoke all on function public.aria_retention_purge(integer) from public, anon, authenticated;
grant execute on function public.aria_retention_purge(integer) to service_role;

commit;

-- RULE 10 verification:
--   select column_name from information_schema.columns where table_name='aria_ai_calls'
--     and column_name in ('cost_tag','cost_usd_micros');                                     -- 2
--   select column_name from information_schema.columns where table_name='aria_privacy_settings'
--     and column_name like '%retention_days';                                                -- 4 (incl. incognito)
--   select relrowsecurity from pg_class where oid='public.aria_data_exports'::regclass;     -- true
