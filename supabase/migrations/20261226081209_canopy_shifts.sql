-- 30_canopy_shifts.sql — CANOPY-SHIFT-1. DRAFT ONLY. NOT APPLIED. For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   Canopy opens and closes the whole business. This adds one new, empty table that remembers each day: when it was opened
--   and by whom, when it was closed, and the closing record (sales, cash, people, stock, tomorrow) as it stood at that moment.
--   It adds only. No existing table is changed. Until it is there, Canopy's Today page says it is not switched on yet.
--
-- Two rules the table itself keeps, so two taps or two screens cannot break them:
--   * one shift open at a time for a business;
--   * a closed shift has a closing time.
-- Can be run twice without harm.

create table if not exists public.canopy_shifts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  business_date date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  opened_by uuid not null,
  closed_at timestamptz,
  closed_by uuid,
  record jsonb,
  created_at timestamptz not null default now(),
  constraint canopy_shifts_closed_has_time check (status = 'open' or closed_at is not null)
);

create unique index if not exists uq_canopy_shifts_one_open on public.canopy_shifts (business_id) where status = 'open';
create index if not exists idx_canopy_shifts_business on public.canopy_shifts (business_id, opened_at desc);

alter table public.canopy_shifts enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'canopy_shifts' and policyname = 'business owner access') then
    create policy "business owner access" on public.canopy_shifts for all to authenticated
      using (business_id in (select id from public.businesses where user_id = auth.uid()))
      with check (business_id in (select id from public.businesses where user_id = auth.uid()));
  end if;
end $$;

-- After: expect 11 columns, relrowsecurity = true, 1 policy, 3 indexes.
--   select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'canopy_shifts';
--   select relrowsecurity from pg_class where oid = 'public.canopy_shifts'::regclass;
--   select policyname from pg_policies where tablename = 'canopy_shifts';  select indexname from pg_indexes where tablename = 'canopy_shifts';
