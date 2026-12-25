-- 25_business_bank.sql — the business's own bank account, for the pay run bank (ABA) file. DRAFT ONLY. NOT APPLIED.
-- For the founder to approve; Claude in chat applies it (RULE 10a).
--
-- IN PLAIN WORDS
--   The bank file has to name the account the wages come out of. Aria has nowhere to keep that. This adds one small table for
--   it, one row per business. It changes no existing table or row. Until it is applied, the form on the Pay page says it is
--   not switched on yet and the bank file keeps refusing. Once it is applied, both start working with no new code.
--
-- WHY A TABLE, NOT COLUMNS ON businesses (this REPLACES item 1 of 22_team3.sql; apply only this one)
--   Many places read whole rows of businesses, and any new column there goes with them. An account number should be read
--   only by the one place that needs it.
--
-- CHECKED BEFORE WRITING (26 Dec 2026, scripts/db-shape/schema.json, 521 tables, and the code)
--   No table holds a business's own BSB or account number. The near misses:
--     bank_accounts        the bank feed: account name, bank name, balances. No BSB, no number.
--     staff_members        each PERSON's account, for their pay.
--     businesses           Stripe, Xero and Basiq ids; no bank account.
--
-- WHO CAN DO WHAT
--   The owner's own login may read the row EXCEPT the full account number (column rights below), and only their own business.
--   Nobody's login may write it directly: the only way in is the app's route, which checks for the owner, asks them to confirm
--   it is them, and records the change. A direct write would skip that, and changing this account decides whose money moves.
--   A manager or staff login sees nothing.
--
-- Can be run twice without harm. No UPDATE, INSERT or DELETE. Nothing is dropped except this file's own policy, made again.

create table if not exists public.business_bank_details (
  business_id     uuid primary key references public.businesses(id) on delete cascade,
  bsb             text not null,          -- 6 digits, no hyphen
  account_number  text not null,          -- 1 to 9 digits
  account_name    text not null,
  bank_code       text not null,          -- the bank's 3 letters in the file, such as NAB
  apca_user_id    text not null,          -- the 6-digit Direct Entry user ID the bank gives the business
  -- What screens show. Empty for a very short number, where three digits would give most of it away.
  account_last3   text generated always as (case when length(account_number) > 5 then right(account_number, 3) end) stored,
  updated_by      uuid references auth.users(id) on delete set null,
  updated_at      timestamptz not null default now(),
  constraint business_bank_details_bsb_check     check (bsb ~ '^[0-9]{6}$'),
  constraint business_bank_details_account_check check (account_number ~ '^[0-9]{1,9}$' and account_number !~ '^0+$'),
  constraint business_bank_details_name_check    check (length(btrim(account_name)) between 1 and 32),
  constraint business_bank_details_code_check    check (bank_code ~ '^[A-Z]{3}$'),
  constraint business_bank_details_apca_check    check (apca_user_id ~ '^[0-9]{6}$')
);

alter table public.business_bank_details enable row level security;
drop policy if exists business_bank_details_owner_read on public.business_bank_details;
create policy business_bank_details_owner_read on public.business_bank_details for select to authenticated
  using (business_id in (select id from public.businesses where user_id = auth.uid()));
-- No insert, update or delete policy, on purpose.

revoke all on public.business_bank_details from anon, authenticated;
grant select (business_id, bsb, account_name, bank_code, apca_user_id, account_last3, updated_at) on public.business_bank_details to authenticated;
grant select, insert, update on public.business_bank_details to service_role;

-- AFTER APPLYING, check:
--   select column_name from information_schema.columns where table_schema = 'public' and table_name = 'business_bank_details';  -- 9 rows
--   select policyname, cmd from pg_policies where tablename = 'business_bank_details';                                           -- 1 row, SELECT
--   select has_column_privilege('authenticated', 'public.business_bank_details', 'account_number', 'select');                    -- false
--   select has_table_privilege('authenticated', 'public.business_bank_details', 'insert');                                       -- false
-- Then refresh scripts/db-shape (snapshot.sql, build-snapshot.ts) and take the business_bank_details lines out of known.json.
-- TO UNDO: drop table public.business_bank_details;  (it loses only what was typed into this form)
