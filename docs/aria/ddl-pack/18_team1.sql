-- TEAM-1 — what a signed-in staff member may change in the database. Steps 1-4 and 6 APPLIED 23 Dec 2026 as 20261223013809_staff_login_lock_and_super_12. Step 5 (index) is NOT applied.
--
-- WHY (read from pg_policies and column_privileges on production, 23 Dec 2026; not exercised, to avoid a write):
--   staff_members_self_portal      UPDATE using (user_id = auth.uid()), no column limit, no WITH CHECK. Authenticated holds UPDATE on
--                                  pay_rate_cents, business_id and user_id. So a staff login plus the public browser key can set its own pay rate.
--   staff_members_business_owner   ALL using (owner OR user_id = auth.uid()): the same hole a second way.
--   staff_leave_staff_self         ALL: a staff login can approve its own leave.
--   staff_documents_business_owner ALL using (owner OR own): can mark its own certificate as checked.
--   pos_rosters_staff_self         SELECT on every roster of the business, drafts and wage costs included.
-- The app needs none of these: since TEAM-1 the staff app reads and writes through the server, which checks the person first.
-- Kept: a staff member can read their own record, leave and documents, and ask for leave (pending only).
-- Order: safe before or after the TEAM-1 code ships, EXCEPT step 4, which must come after it (the old portal read rosters directly).

begin;

-- 1. Staff record: read your own, change nothing.
drop policy if exists staff_members_self_portal on public.staff_members;
drop policy if exists staff_members_business_owner on public.staff_members;
create policy staff_members_self_read on public.staff_members for select to authenticated using (user_id = (select auth.uid()));
-- own_staff (owner, ALL) stays and is what the dashboard uses.

-- 2. Leave: read your own, ask as pending.
drop policy if exists staff_leave_staff_self on public.staff_leave;
drop policy if exists staff_leave_business_owner on public.staff_leave;
create policy staff_leave_self_read on public.staff_leave for select to authenticated
  using (staff_id in (select id from public.staff_members where user_id = (select auth.uid())));
create policy staff_leave_self_ask on public.staff_leave for insert to authenticated
  with check (status = 'pending' and approved_at is null and approved_by is null
    and exists (select 1 from public.staff_members m where m.id = staff_leave.staff_id and m.business_id = staff_leave.business_id and m.user_id = (select auth.uid())));
-- own_staff_leave (owner, ALL) stays.

-- 3. Documents: read your own. Adding one goes through the server.
drop policy if exists staff_documents_business_owner on public.staff_documents;
create policy staff_documents_self_read on public.staff_documents for select to authenticated
  using (staff_id in (select id from public.staff_members where user_id = (select auth.uid())));
-- own_staff_docs (owner, ALL) stays.

-- 4. Rosters: AFTER the TEAM-1 deploy.
drop policy if exists pos_rosters_staff_self on public.pos_rosters;

commit;

-- 5. One open timesheet per person. The app checks first; this makes two quick taps impossible to double up. Run on its own (not in a transaction).
create unique index concurrently if not exists pos_timesheets_one_open_per_person
  on public.pos_timesheets (business_id, staff_member_id) where clock_out is null and staff_member_id is not null;

-- 6. DECISION, not run: superannuation. staff_members.superannuation_rate defaults to 11.5 and all 6 live rows hold 11.5.
--    payroll.ts also falls back to 11.5. The ATO super guarantee rate has been 12% since 1 July 2025. No pay run exists yet.
-- alter table public.staff_members alter column superannuation_rate set default 12;
-- update public.staff_members set superannuation_rate = 12 where superannuation_rate = 11.5;

-- VERIFY
-- select tablename, policyname, cmd from pg_policies where schemaname='public' and tablename in ('staff_members','staff_leave','staff_documents','pos_rosters') order by 1,2;
-- select indexname from pg_indexes where indexname = 'pos_timesheets_one_open_per_person';
