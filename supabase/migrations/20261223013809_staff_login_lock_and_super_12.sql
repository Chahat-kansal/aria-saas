-- STAFF-LOCK-1 (23 Dec 2026) — approved by the founder: only the owner may change pay, leave approvals, certificates and rosters.
-- A staff login could update its own staff_members row (pay_rate_cents, business_id), approve its own leave, mark its own
-- certificate checked, and read every roster with wage costs. The owner policies (own_staff, own_staff_leave, own_staff_docs,
-- owner_pos_rosters) are unchanged.

drop policy if exists staff_members_self_portal on public.staff_members;
drop policy if exists staff_members_business_owner on public.staff_members;
create policy staff_members_self_read on public.staff_members for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists staff_leave_staff_self on public.staff_leave;
drop policy if exists staff_leave_business_owner on public.staff_leave;
create policy staff_leave_self_read on public.staff_leave for select to authenticated
  using (staff_id in (select id from public.staff_members where user_id = (select auth.uid())));
create policy staff_leave_self_ask on public.staff_leave for insert to authenticated
  with check (status = 'pending' and approved_at is null and approved_by is null
    and exists (select 1 from public.staff_members m where m.id = staff_leave.staff_id and m.business_id = staff_leave.business_id and m.user_id = (select auth.uid())));

drop policy if exists staff_documents_business_owner on public.staff_documents;
create policy staff_documents_self_read on public.staff_documents for select to authenticated
  using (staff_id in (select id from public.staff_members where user_id = (select auth.uid())));

drop policy if exists pos_rosters_staff_self on public.pos_rosters;

-- PAY-TAX-1 — super guarantee is 12% since 1 July 2025.
alter table public.staff_members      alter column superannuation_rate set default 12;
alter table public.payroll_line_items alter column superannuation_rate set default 12;
alter table public.super_obligations  alter column super_rate_pct set default 12, alter column super_rate set default 0.12;
update public.staff_members set superannuation_rate = 12 where superannuation_rate = 11.5;
