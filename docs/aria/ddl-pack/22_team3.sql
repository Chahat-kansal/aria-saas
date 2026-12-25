-- 22_team3.sql — TEAM-3 (owner, HR and pay). DRAFT ONLY. Nothing here has been applied, and nothing TEAM-3 shipped in
-- items 1 to 5 needs it to work. Each block says what stays switched off until it is applied.
-- Read against production on 23 Dec 2026: none of these columns exists today.

-- 1. DO NOT APPLY THIS ITEM: replaced by 25_business_bank.sql, which the code now uses (26 Dec 2026).
--    The business's own bank account, for the bank (ABA) file. Parity row 158.
--    Until applied: the bank file refuses to generate (payroll.ts abaBusinessAccountProblem), and early pay is paid by the
--    owner from their own banking and ticked "paid". Write path to build after: an owner-only settings form with step-up.
alter table public.businesses
  add column if not exists bank_bsb text,
  add column if not exists bank_account text,
  add column if not exists bank_account_name text,
  add column if not exists bank_apca_user_id text;   -- the 6-digit user id the bank issues for ABA files
alter table public.businesses
  add constraint businesses_bank_bsb_format check (bank_bsb is null or bank_bsb ~ '^\d{6}$') not valid,
  add constraint businesses_bank_account_format check (bank_account is null or bank_account ~ '^\d{1,9}$') not valid;

-- 2. The day a pay run was actually paid. Until applied: a pay slip's "date of payment" is the day the run was approved.
alter table public.payroll_runs add column if not exists paid_on date;

-- 3. Nothing else. Leave rules, manager permissions, award settings, pay items, super fund and early pay live in existing
--    columns (agent_settings.config, staff_members.custom_fields, pos_timesheets.allowances, payroll_runs.line_items).
--    If early pay grows past a few hundred requests a venue, move it to its own table; the document keeps the last 400.
