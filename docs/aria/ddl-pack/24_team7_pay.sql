-- 24_team7_pay.sql — TEAM-7 (timecards and pay). DRAFT ONLY. NOT APPLIED. For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   Today Aria has nowhere to write down four things a pay system needs: which pay period a timesheet belongs to and
--   whether that period is closed; which pay run paid a timesheet; who changed a timesheet and why; and what a day's
--   sales were planned to be. This file adds the places to write them. It adds only. It changes no existing row, removes
--   nothing, and nothing Aria does today depends on it. Until it is applied, "hours are paid once" is kept by the code
--   alone (src/lib/staff/payroll-once.ts), and there is no lock: a timesheet can still be edited after it has been paid.
--
--   Seven items:
--     1. pay_periods                     the pay period, open or closed, per shop
--     2. pos_timesheets, three columns   which run paid it, which period it is in, when the staff member confirmed it
--     3. timesheet_edits                 every change to a timesheet: what, from, to, who, when, why
--     4. pay_corrections                 a fix made after a period closed, and the later run that paid it
--     5. payroll_line_items.pay_lines    a person's pay split by type (ordinary, evening, Saturday, ...)
--     6. sales_plans                     the planned sales for a day, and the manager's own figure over it
--     7. no two live pay runs over the same dates   WRITTEN BUT SWITCHED OFF: read the warning at item 7
--
-- WHAT WAS CHECKED BEFORE WRITING (25 Dec 2026, project nxfzippunqvqsvkmwtjv, SELECT only, plus supabase/migrations and
-- src/types/database.types.ts):
--   * None of pay_periods, timesheet_edits, pay_corrections, sales_plans exists. No table with "timesheet" in its name
--     exists other than pos_timesheets.
--   * pos_timesheets has no payroll_run_id, pay_period_id or staff_confirmed_at. Its only CHECK is break_type in
--     ('paid','unpaid'). It has no triggers. 141 rows, none with a null business_id.
--   * Timesheet edit history has NO table today. It lives inside pos_timesheets.allowances (a JSON list; entries of
--     type 'edit' written by src/app/api/staff/timesheets/[id]/route.ts and read by historyLines in
--     src/lib/staff/timesheet-check-load.ts). So item 3 is needed. This file does not copy the old entries across.
--   * payroll_line_items has no pay_lines. It has timesheet_ids text[] and two identical owner policies
--     (owner_access, payroll_line_items_owner) and two identical indexes (idx_payroll_line_items_run, idx_pli_run).
--     Left alone here.
--   * payroll_runs: 0 rows live. status is free text with NO CHECK (the code writes 'draft', 'approved' and, since
--     TEAM-7, 'cancelled'). pay_frequency is text, default 'fortnightly', and the code never sets it, so every run would
--     say fortnightly whatever the dates. No unique or overlap rule of any kind.
--   * labour_demand_forecast exists (one row per business, date and HOUR, written by the forecast job; unique on
--     business_id, forecast_date, hour_of_day). sales_plans is not a copy of it: it is one row per DAY, holding the figure
--     the week was planned on and the manager's override.
--   * Extensions installed: pgcrypto, uuid-ossp, vector, pg_stat_statements, supabase_vault. btree_gist is available
--     (1.7) but NOT installed. That matters for item 7.
--   * Row security on the neighbouring staff tables (payroll_runs, payroll_line_items, pos_timesheets, staff_leave,
--     staff_leave_balances, staff_availability, pos_rosters) is the same everywhere: the owner may do everything where
--       business_id in (select id from businesses where user_id = auth.uid())
--     and, where staff read their own rows (pos_timesheets, staff_leave_balances), a SELECT policy on
--       staff_member_id in (select id from staff_members where user_id = auth.uid()).
--     The policies below copy that. The app itself reads and writes these through server routes (service role), which
--     row security does not limit.
--
-- Every statement can be run twice without harm (IF NOT EXISTS; policies are dropped and made again by name, and only on
-- the four tables this file creates). No UPDATE, INSERT or DELETE of any row. Nothing that exists today is dropped.


-- ── 1. pay_periods ────────────────────────────────────────────────────────────────────────────────────────────────────
-- What it is for: the pay period a shop works to, and whether it is still open or has been closed and locked.
create table if not exists public.pay_periods (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.businesses(id) on delete cascade,
  outlet_id     uuid references public.pos_outlets(id) on delete set null,   -- null = the whole business
  period_start  date not null,
  period_end    date not null,
  status        text not null default 'open',
  closed_by     uuid references auth.users(id) on delete set null,
  closed_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint pay_periods_status_check check (status in ('open', 'closed')),
  constraint pay_periods_dates_check check (period_end >= period_start),
  -- closed means someone closed it at a time; open means nobody has.
  constraint pay_periods_closed_check check ((status = 'closed') = (closed_at is not null))
);
-- One period per business, shop and start date. outlet_id can be empty, and two empty values do not count as equal in a
-- plain unique rule, so the empty one is stood in for by a fixed id (the same way 21_team2.sql does it).
create unique index if not exists pay_periods_business_outlet_start
  on public.pay_periods (business_id, coalesce(outlet_id, '00000000-0000-0000-0000-000000000000'::uuid), period_start);
alter table public.pay_periods enable row level security;
drop policy if exists pay_periods_owner on public.pay_periods;
create policy pay_periods_owner on public.pay_periods for all
  using (business_id in (select id from public.businesses where user_id = auth.uid()))
  with check (business_id in (select id from public.businesses where user_id = auth.uid()));


-- ── 2. pos_timesheets: three new columns ──────────────────────────────────────────────────────────────────────────────
-- What they are for: payroll_run_id says which pay run paid this timesheet (empty = not paid yet), so hours can be paid
-- once by the database and not only by the code; pay_period_id says which period it belongs to, so a closed period can
-- refuse changes; staff_confirmed_at is when the staff member said "yes, these are my hours".
-- All three start empty on every existing row. Nothing is filled in for past timesheets.
alter table public.pos_timesheets
  add column if not exists payroll_run_id     uuid references public.payroll_runs(id) on delete set null,
  add column if not exists pay_period_id      uuid references public.pay_periods(id) on delete set null,
  add column if not exists staff_confirmed_at timestamptz;
create index if not exists pos_timesheets_payroll_run on public.pos_timesheets (payroll_run_id) where payroll_run_id is not null;
create index if not exists pos_timesheets_pay_period  on public.pos_timesheets (pay_period_id)  where pay_period_id is not null;
-- Row security on pos_timesheets is unchanged. NOTE: its owner policy lets the owner's own login write any column of a
-- timesheet, these three included. The app writes through server routes; if the lock is to hold against a direct
-- database login too, that needs a trigger, which is a later request and not in this file.


-- ── 3. timesheet_edits ────────────────────────────────────────────────────────────────────────────────────────────────
-- What it is for: one row for every change made to a timesheet after the clock: which field, the old value, the new
-- value, who, when and why. The original is never lost.
-- (No such table exists today; the history sits inside pos_timesheets.allowances. See the notes at the top.)
create table if not exists public.timesheet_edits (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  -- Kept if the timesheet itself is ever removed: the record of the change must outlive it.
  timesheet_id    uuid references public.pos_timesheets(id) on delete set null,
  staff_member_id uuid references public.staff_members(id) on delete set null,
  field           text not null,          -- 'clock_in', 'clock_out', 'break_minutes', 'pay_rate_cents', ...
  old_value       text,                   -- as text, exactly as it stood; empty = there was none
  new_value       text,
  reason          text,
  edited_by       uuid references auth.users(id) on delete set null,
  edited_by_name  text,                   -- the name at the time, so it still reads right if the login goes
  edited_at       timestamptz not null default now()
);
create index if not exists timesheet_edits_timesheet on public.timesheet_edits (timesheet_id, edited_at);
create index if not exists timesheet_edits_business_when on public.timesheet_edits (business_id, edited_at desc);
alter table public.timesheet_edits enable row level security;
-- The owner may read and add. There is deliberately no policy to change or remove a row: history is added to, never
-- rewritten. (The neighbouring tables give the owner everything; this one is narrower on purpose.)
drop policy if exists timesheet_edits_owner_read on public.timesheet_edits;
create policy timesheet_edits_owner_read on public.timesheet_edits for select
  using (business_id in (select id from public.businesses where user_id = auth.uid()));
drop policy if exists timesheet_edits_owner_add on public.timesheet_edits;
create policy timesheet_edits_owner_add on public.timesheet_edits for insert
  with check (business_id in (select id from public.businesses where user_id = auth.uid()));
-- A staff member may read the changes made to their own timesheets (as pos_timesheets_staff_self lets them read the timesheet).
drop policy if exists timesheet_edits_staff_self on public.timesheet_edits;
create policy timesheet_edits_staff_self on public.timesheet_edits for select
  using (staff_member_id in (select id from public.staff_members where user_id = auth.uid()));


-- ── 4. pay_corrections ────────────────────────────────────────────────────────────────────────────────────────────────
-- What it is for: a fix to someone's pay made after the period was closed. It keeps the old amount and the new one, the
-- reason, who made it, and which later pay run paid the difference (empty until one does).
create table if not exists public.pay_corrections (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  staff_member_id uuid references public.staff_members(id) on delete set null,
  staff_name      text,                   -- the name at the time (payroll_line_items keeps one the same way)
  pay_period_id   uuid references public.pay_periods(id) on delete set null,     -- the closed period being corrected
  timesheet_id    uuid references public.pos_timesheets(id) on delete set null,
  old_cents       integer not null,
  new_cents       integer not null,
  reason          text not null,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  paid_in_run_id  uuid references public.payroll_runs(id) on delete set null,    -- empty = still to be paid
  constraint pay_corrections_reason_check check (length(btrim(reason)) > 0)
);
create index if not exists pay_corrections_unpaid on public.pay_corrections (business_id, staff_member_id) where paid_in_run_id is null;
create index if not exists pay_corrections_run on public.pay_corrections (paid_in_run_id) where paid_in_run_id is not null;
alter table public.pay_corrections enable row level security;
-- The owner may read and add. Marking one as paid is done by the server when a pay run is approved, not by a login.
drop policy if exists pay_corrections_owner_read on public.pay_corrections;
create policy pay_corrections_owner_read on public.pay_corrections for select
  using (business_id in (select id from public.businesses where user_id = auth.uid()));
drop policy if exists pay_corrections_owner_add on public.pay_corrections;
create policy pay_corrections_owner_add on public.pay_corrections for insert
  with check (business_id in (select id from public.businesses where user_id = auth.uid()));
drop policy if exists pay_corrections_staff_self on public.pay_corrections;
create policy pay_corrections_staff_self on public.pay_corrections for select
  using (staff_member_id in (select id from public.staff_members where user_id = auth.uid()));


-- ── 5. payroll_line_items.pay_lines ───────────────────────────────────────────────────────────────────────────────────
-- What it is for: one person's pay on one run, split by type. A list of { type, hours, rate_cents, cents, reason },
-- for example ordinary, evening, Saturday, Sunday, public holiday, overtime. Empty list on every existing row.
alter table public.payroll_line_items
  add column if not exists pay_lines jsonb not null default '[]'::jsonb;
-- The list must be a list. ADD CONSTRAINT has no IF NOT EXISTS, so it is added only when it is not there yet.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'payroll_line_items_pay_lines_is_list' and conrelid = 'public.payroll_line_items'::regclass) then
    alter table public.payroll_line_items
      add constraint payroll_line_items_pay_lines_is_list check (jsonb_typeof(pay_lines) = 'array');
  end if;
end $$;
-- (payroll_line_items has 0 rows today, so the check has nothing to fail on.)


-- ── 6. sales_plans ────────────────────────────────────────────────────────────────────────────────────────────────────
-- What it is for: the sales a shop planned for one day (the forecast the week was built on) and, if the manager typed
-- their own figure over it, that figure with who and when. Dollars, like every other amount not named *_cents.
create table if not exists public.sales_plans (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  outlet_id       uuid references public.pos_outlets(id) on delete set null,     -- null = the whole business
  plan_date       date not null,
  forecast_amount numeric(12,2),          -- what Aria expected; empty = no forecast could be made (never a made-up 0)
  override_amount numeric(12,2),          -- what the manager says instead; empty = no override
  overridden_by   uuid references auth.users(id) on delete set null,
  overridden_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint sales_plans_amounts_check check ((forecast_amount is null or forecast_amount >= 0) and (override_amount is null or override_amount >= 0))
);
create unique index if not exists sales_plans_business_outlet_date
  on public.sales_plans (business_id, coalesce(outlet_id, '00000000-0000-0000-0000-000000000000'::uuid), plan_date);
alter table public.sales_plans enable row level security;
drop policy if exists sales_plans_owner on public.sales_plans;
create policy sales_plans_owner on public.sales_plans for all
  using (business_id in (select id from public.businesses where user_id = auth.uid()))
  with check (business_id in (select id from public.businesses where user_id = auth.uid()));
-- CODE NOTE: a plain upsert cannot name this unique rule (it is on an expression). The writer must look the row up and
-- then insert or update, or always store a real outlet id. Same for pay_periods.


-- ── 7. No two live pay runs over the same dates ───────────────────────────────────────────────────────────────────────
-- What it is for: the database itself refuses a second pay run for the same business and pay frequency whose dates
-- overlap a run that is not cancelled or rejected.
--
-- WARNING, READ BEFORE APPLYING. NOTHING IN THIS ITEM RUNS AS THE FILE STANDS: BOTH CHOICES ARE COMMENTED OUT.
--   (a) Today, a timesheet approved late (after its week's run was approved) is paid by making a second run for the same
--       dates; the code puts only the unpaid hours in it. Either choice below REFUSES that second run. Apply item 7 only
--       once late hours go into the NEXT period's run as a correction (item 4). Until then the save would fail with a
--       database error the screen shows as "Failed to create payroll run".
--   (b) payroll_runs.pay_frequency is never set by the code, so every run says 'fortnightly'. The rule is "same business
--       and frequency", so the code must start writing the real frequency first, or a weekly run and a monthly run that
--       overlap would be refused as if they were the same kind.
--   (c) "Hours are paid once" does not need this item. Item 2's payroll_run_id is the stronger rule, because it is about
--       the timesheet, not the dates.
--
-- CHOICE A, the full rule (any overlap). It needs an extension, btree_gist, which is available on this database but is
-- NOT switched on. Switching an extension on is a decision of its own.
--   create extension if not exists btree_gist with schema extensions;
--   alter table public.payroll_runs
--     add constraint payroll_runs_no_overlap
--     exclude using gist (business_id with =, pay_frequency with =, daterange(period_start, period_end, '[]') with &&)
--     where (status not in ('cancelled', 'rejected'));
--   (ADD CONSTRAINT has no IF NOT EXISTS; run once, or wrap in a check on pg_constraint.)
--
-- CHOICE B, the simpler rule, no extension. It stops two live runs that START on the same day for the same business and
-- frequency. It does NOT stop 14 to 20 Dec beside 17 to 23 Dec.
--   create unique index if not exists payroll_runs_one_live_per_start
--     on public.payroll_runs (business_id, pay_frequency, period_start)
--     where status not in ('cancelled', 'rejected');
--
-- Either way: payroll_runs has 0 rows today, so neither can fail on what is already there.


-- ── Check after applying (RULE 10) ────────────────────────────────────────────────────────────────────────────────────
--   select table_name from information_schema.tables where table_schema = 'public'
--     and table_name in ('pay_periods', 'timesheet_edits', 'pay_corrections', 'sales_plans');                        -- 4 rows
--   select column_name from information_schema.columns where table_schema = 'public' and table_name = 'pos_timesheets'
--     and column_name in ('payroll_run_id', 'pay_period_id', 'staff_confirmed_at');                                   -- 3 rows
--   select column_name from information_schema.columns where table_schema = 'public' and table_name = 'payroll_line_items'
--     and column_name = 'pay_lines';                                                                                  -- 1 row
--   select indexname from pg_indexes where schemaname = 'public' and indexname in ('pay_periods_business_outlet_start',
--     'sales_plans_business_outlet_date', 'pos_timesheets_payroll_run', 'pos_timesheets_pay_period', 'timesheet_edits_timesheet',
--     'timesheet_edits_business_when', 'pay_corrections_unpaid', 'pay_corrections_run');                              -- 8 rows
--   select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace
--     and relname in ('pay_periods', 'timesheet_edits', 'pay_corrections', 'sales_plans');                            -- 4 rows, all true
--   select tablename, policyname, cmd from pg_policies where schemaname = 'public'
--     and tablename in ('pay_periods', 'timesheet_edits', 'pay_corrections', 'sales_plans') order by 1, 2;            -- 8 rows
--   select conname, pg_get_constraintdef(oid) from pg_constraint where contype = 'c' and conrelid in
--     ('public.pay_periods'::regclass, 'public.pay_corrections'::regclass, 'public.sales_plans'::regclass, 'public.payroll_line_items'::regclass);  -- 6 rows
