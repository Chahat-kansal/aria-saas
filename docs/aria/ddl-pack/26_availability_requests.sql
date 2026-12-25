-- 26_availability_requests.sql — TEAM-7 (bar 19). DRAFT ONLY. NOT APPLIED. For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   Today, when a staff member says "I can't work Tuesdays", it counts the moment they save it. There is nowhere to write "waiting for the
--   owner", so it can never be a request. This adds that: three columns, and one rule that a staff member's own entry starts as waiting.
--   Every row that exists today becomes 'approved', so every roster reads exactly as it does now.
--
-- WHAT CHANGES FOR PEOPLE WHEN IT IS APPLIED (this is the decision to make)
--   A staff member's new "can't work" waits in the owner's Requests list and does not count until the owner says yes. Until then their old
--   days stand. An owner's own entry still counts at once. If "can't work" should keep counting at once, do not apply this.
--
-- ORDER: put the code live FIRST, then apply this. The code (src/lib/staff/availability-requests.ts) works either way and notices the new
--   column within a minute. Code from before it saves with no status, which the rule at item 2 would refuse for staff.
--
-- WHAT WAS CHECKED: the column list in scripts/db-shape/schema.json only (id, business_id, staff_member_id, day_of_week, specific_date,
--   unavailable_from, unavailable_until, reason, is_recurring, created_at). The live database was NOT read for this draft.
--   BEFORE APPLYING, read the live policies and constraints:
--     select policyname, permissive, cmd, roles, qual, with_check from pg_policies where schemaname='public' and tablename='staff_availability';
--     select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid='public.staff_availability'::regclass;
--     select relrowsecurity from pg_class where oid='public.staff_availability'::regclass;   -- must be true, or item 2 does nothing
--
-- Adds only. Nothing is dropped except this file's own two policies when it is run again. Existing policies are not touched.

-- ── 1. somewhere to keep the answer ─────────────────────────────────────────────────────────────────────────────────────
alter table public.staff_availability add column if not exists status text not null default 'approved';
alter table public.staff_availability add column if not exists decided_by uuid references auth.users(id) on delete set null;
alter table public.staff_availability add column if not exists decided_at timestamptz;

do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.staff_availability'::regclass and conname = 'staff_availability_status_check') then
    alter table public.staff_availability add constraint staff_availability_status_check check (status in ('pending', 'approved', 'declined'));
  end if;
end $$;

-- What is waiting, for the Requests list.
create index if not exists staff_availability_pending_idx on public.staff_availability (business_id, created_at) where status = 'pending';

-- ── 2. nobody approves their own ────────────────────────────────────────────────────────────────────────────────────────
-- RESTRICTIVE: these only ever narrow what the existing policies already allow; they give nobody anything new. The owner of the business may
-- write any status. Anyone else signed in may only write a row that is waiting. The app's server routes use the service role, which is not limited.
drop policy if exists staff_availability_own_insert_waits on public.staff_availability;
create policy staff_availability_own_insert_waits on public.staff_availability as restrictive for insert to authenticated
  with check (
    (status = 'pending' and decided_by is null and decided_at is null)
    or business_id in (select id from public.businesses where user_id = (select auth.uid()))
  );
drop policy if exists staff_availability_own_update_waits on public.staff_availability;
create policy staff_availability_own_update_waits on public.staff_availability as restrictive for update to authenticated
  using (true)
  with check (
    (status = 'pending' and decided_by is null and decided_at is null)
    or business_id in (select id from public.businesses where user_id = (select auth.uid()))
  );

-- ── 3. check it landed ──────────────────────────────────────────────────────────────────────────────────────────────────
-- select column_name from information_schema.columns where table_schema='public' and table_name='staff_availability' and column_name in ('status','decided_by','decided_at');   -- 3 rows
-- select conname from pg_constraint where conrelid='public.staff_availability'::regclass and conname='staff_availability_status_check';                                         -- 1 row
-- select policyname from pg_policies where tablename='staff_availability' and policyname like 'staff_availability_own_%_waits';                                                -- 2 rows
-- select status, count(*) from public.staff_availability group by 1;                                                                                                           -- approved only
