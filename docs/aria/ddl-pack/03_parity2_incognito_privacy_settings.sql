-- DDL-PACK-PARITY · 03 · PARITY-2 (A14, A15) — incognito chats (kept 30 days) + per-business privacy settings
-- PROPOSED. NOT APPLIED.
-- Founder decision already given (coordinator session): "private chats kept 30 days".
-- LIVE FACTS (20 Dec 2026): aria_conversations 851 rows, columns include deleted_at, search_tsv,
--   messages jsonb; no incognito/retention column anywhere in public. pg_cron NOT installed, so the
--   purge runs from a Vercel cron calling aria_purge_expired_incognito() with the service role.
--   deletion_audit_log(table_name,row_id,action,old_data,performed_by,performed_at,business_id,reason) exists.
--   ADD COLUMN with a constant default is a metadata-only change on PG 17 (no table rewrite).
--
-- WHAT "INCOGNITO" MEANS IN THE DATABASE:
--   * the thread row exists only so the live chat works; purge_after = created + 30 days;
--   * a CHECK makes an incognito row impossible without a purge date;
--   * feedback (02) and evidence-ledger rows (06) cascade away with it.
-- WHAT IT CANNOT DO (code must, see DDL-PACK-PARITY.md): keep the text out of aria_business_memory,
--   briefs, aria_conversation_summaries, and aria_ai_calls.request_summary/response_summary
--   (aria_ai_calls has no conversation_id, so the purge cannot reach those rows).
--
-- ROLLBACK: drop function public.aria_purge_expired_incognito();
--           drop table public.aria_privacy_settings;
--           alter table public.aria_conversations drop constraint aria_conversations_incognito_needs_purge,
--             drop column purge_after, drop column is_incognito;   (only before any code reads them)

begin;

alter table public.aria_conversations add column if not exists is_incognito boolean not null default false;
alter table public.aria_conversations add column if not exists purge_after  timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='aria_conversations_incognito_needs_purge'
                 and conrelid='public.aria_conversations'::regclass) then
    alter table public.aria_conversations add constraint aria_conversations_incognito_needs_purge
      check (not is_incognito or (purge_after is not null and purge_after <= created_at + interval '30 days'));
  end if;
end $$;

create index if not exists aria_conversations_purge_due_idx
  on public.aria_conversations (purge_after) where purge_after is not null;

-- One row per business. No row = every default below (memory on, sensitive off).
create table if not exists public.aria_privacy_settings (
  business_id               uuid primary key references public.businesses(id) on delete cascade,
  memory_enabled            boolean not null default true,    -- A15 "memory off" / pause
  memory_paused_at          timestamptz,
  memory_sensitive_opt_in   boolean not null default false,   -- H: sensitive topics never remembered unless owner opts in
  incognito_retention_days  smallint not null default 30 check (incognito_retention_days between 1 and 30),
  updated_by                uuid references auth.users(id),
  updated_at                timestamptz not null default now(),
  check (memory_enabled or memory_paused_at is not null)
);

alter table public.aria_privacy_settings enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aria_privacy_settings'
                 and policyname='aria_privacy_settings_owner_select') then
    create policy aria_privacy_settings_owner_select on public.aria_privacy_settings
      for select to authenticated
      using (business_id in (select businesses.id from public.businesses where businesses.user_id = auth.uid()));
  end if;
end $$;

-- Purge: deletes expired incognito threads, logs ids only (never the content) to deletion_audit_log.
create or replace function public.aria_purge_expired_incognito(p_limit integer default 500)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  with doomed as (
    select c.id, c.business_id from public.aria_conversations c
     where c.is_incognito and c.purge_after < now()
     order by c.purge_after
     limit greatest(1, least(p_limit, 5000))
  ), gone as (
    delete from public.aria_conversations c using doomed d where c.id = d.id
    returning c.id, c.business_id
  )
  insert into public.deletion_audit_log (table_name, row_id, action, old_data, performed_by, performed_at, business_id, reason)
  select 'aria_conversations', g.id, 'retention_purge', null, null, now(), g.business_id, 'incognito_expired'
    from gone g;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.aria_purge_expired_incognito(integer) from public, anon, authenticated;
grant execute on function public.aria_purge_expired_incognito(integer) to service_role;

commit;

-- RULE 10 verification:
--   select column_name from information_schema.columns where table_name='aria_conversations'
--     and column_name in ('is_incognito','purge_after');                                         -- 2 rows
--   select relrowsecurity from pg_class where oid='public.aria_privacy_settings'::regclass;     -- true
--   select grantee from information_schema.routine_privileges where routine_name='aria_purge_expired_incognito'
--     and grantee in ('anon','authenticated','PUBLIC');                                          -- 0 rows
