-- PAY-SAFE-1 — PROPOSED DDL. NOT APPLIED. Written by Claude Code under RULE 10a for the lead to review
-- and apply via Supabase MCP. Additive only: four new tables, no drops, no change to any existing table.
-- Once applied, commit THIS FILE byte-identical as supabase/migrations/<ts>_pay_safe_1.sql.
--
-- Engine that reads these: src/lib/security/pay-safe.ts (Phase 1, committed).
-- Live facts this is built on (information_schema, 19 Dec 2026):
--   • no table stores supplier bank details; staff bank details live on staff_members
--     (bank_bsb, bank_account, bank_account_number — TWO account columns, see run log)
--   • no business membership table: ownership is businesses.user_id; the "team" is staff_members
--     (user_id = their login). Approvers are therefore staff_members rows with a login.
--   • payroll_runs: 0 rows; staff_members with bank details: 0. Nothing to backfill, none intended.
--
-- No DROP of any kind (triggers/policies are created once on new tables).
-- Writes to all four tables happen ONLY through server routes (service role) after owner step-up.
-- RLS gives the owner read access; no INSERT/UPDATE/DELETE policy exists for anon/authenticated,
-- so a stolen browser session cannot write a "confirmed" row directly through PostgREST.

begin;

-- 1. Every call-back the owner logs, confirmed OR denied. The LATEST row per payee is the trusted
--    destination; a payment line whose fingerprint differs is held. Append-only (no UPDATE).
create table if not exists public.payment_destination_confirmations (
  id                     uuid primary key default gen_random_uuid(),
  business_id            uuid not null references public.businesses(id) on delete cascade,
  payee_kind             text not null check (payee_kind in ('staff','supplier')),
  -- staff_members.id or pos_suppliers.id (polymorphic → no FK; the route verifies it belongs to business_id)
  payee_id               uuid not null,
  -- HMAC-SHA256 hex of the normalised destination (pay-safe.ts destinationFingerprint). Never the number.
  destination_fingerprint text not null check (destination_fingerprint ~ '^[0-9a-f]{64}$'),
  destination_masked     text not null check (length(destination_masked) between 3 and 80),
  outcome                text not null check (outcome in ('confirmed','denied')),
  callback_spoke_to      text not null check (length(btrim(callback_spoke_to)) between 2 and 120),
  callback_number_e164   text not null check (callback_number_e164 ~ '^\+61[0-9]{9}$'),
  callback_number_source text not null check (callback_number_source in ('staff_members.mobile','pos_suppliers.phone')),
  called_at              timestamptz not null,
  stepup_verified_at     timestamptz not null,
  confirmed_by           uuid not null references auth.users(id),
  note                   text check (note is null or length(note) <= 500),
  created_at             timestamptz not null default now(),
  check (called_at <= created_at + interval '5 minutes'),
  check (stepup_verified_at <= created_at + interval '1 minute')
);
create index if not exists payment_destination_confirmations_payee_idx
  on public.payment_destination_confirmations (business_id, payee_kind, payee_id, created_at desc);

-- 2. Owner-set co-sign threshold. One row per business; no row = co-sign not configured.
create table if not exists public.payment_cosign_policies (
  business_id     uuid primary key references public.businesses(id) on delete cascade,
  threshold_cents bigint not null check (threshold_cents > 0),
  updated_by      uuid not null references auth.users(id),
  updated_at      timestamptz not null default now()
);

-- 3. Designated second approvers (family members / managers) — existing staff_members with a login.
create table if not exists public.payment_cosign_approvers (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  staff_member_id uuid not null references public.staff_members(id) on delete cascade,
  added_by        uuid not null references auth.users(id),
  added_at        timestamptz not null default now(),
  unique (business_id, staff_member_id)
);

-- 4. Approvals of one exact batch (e.g. one payroll run's ABA file). The batch fingerprint covers every
--    payee, destination and amount, so changing any line voids earlier approvals. The UNIQUE constraint
--    is the database-level "the same person cannot approve twice".
create table if not exists public.payment_batch_approvals (
  id                 uuid primary key default gen_random_uuid(),
  business_id        uuid not null references public.businesses(id) on delete cascade,
  subject_kind       text not null check (subject_kind in ('payroll_aba')),
  subject_id         uuid not null,
  batch_fingerprint  text not null check (batch_fingerprint ~ '^[0-9a-f]{64}$'),
  amount_cents       bigint not null check (amount_cents >= 0),
  approver_user_id   uuid not null references auth.users(id),
  role               text not null check (role in ('initiator','cosigner')),
  stepup_verified_at timestamptz not null,
  approved_at        timestamptz not null default now(),
  unique (subject_kind, subject_id, batch_fingerprint, approver_user_id)
);
create index if not exists payment_batch_approvals_subject_idx
  on public.payment_batch_approvals (business_id, subject_kind, subject_id);

-- Append-only: confirmations and approvals are a record of what a person did. No UPDATE, by anyone.
-- (DELETE is left to the business-deletion cascade; no role is granted it below.)
create or replace function public.pay_safe_block_update() returns trigger
  language plpgsql set search_path = public as $$
begin
  raise exception 'PAY-SAFE-1: % rows are append-only', tg_table_name using errcode = 'check_violation';
end $$;

create trigger payment_destination_confirmations_no_update before update on public.payment_destination_confirmations
  for each row execute function public.pay_safe_block_update();
create trigger payment_batch_approvals_no_update before update on public.payment_batch_approvals
  for each row execute function public.pay_safe_block_update();

-- RLS: owner read-only. Writes go through the service role after step-up in the route.
alter table public.payment_destination_confirmations enable row level security;
alter table public.payment_cosign_policies           enable row level security;
alter table public.payment_cosign_approvers          enable row level security;
alter table public.payment_batch_approvals           enable row level security;

create policy payment_destination_confirmations_owner_read on public.payment_destination_confirmations
  for select using (business_id in (select id from public.businesses where user_id = auth.uid()));
create policy payment_cosign_policies_owner_read on public.payment_cosign_policies
  for select using (business_id in (select id from public.businesses where user_id = auth.uid()));
create policy payment_cosign_approvers_owner_read on public.payment_cosign_approvers
  for select using (business_id in (select id from public.businesses where user_id = auth.uid()));
create policy payment_batch_approvals_owner_read on public.payment_batch_approvals
  for select using (business_id in (select id from public.businesses where user_id = auth.uid()));

revoke insert, update, delete on public.payment_destination_confirmations from anon, authenticated;
revoke insert, update, delete on public.payment_cosign_policies           from anon, authenticated;
revoke insert, update, delete on public.payment_cosign_approvers          from anon, authenticated;
revoke insert, update, delete on public.payment_batch_approvals           from anon, authenticated;

commit;

-- RULE 10 verification after apply (expect 4, 4, 2, 4):
-- select count(*) from information_schema.tables where table_schema='public' and table_name in
--   ('payment_destination_confirmations','payment_cosign_policies','payment_cosign_approvers','payment_batch_approvals');
-- select count(*) from pg_policies where tablename like 'payment_%' and policyname like '%_owner_read';
-- select count(*) from pg_trigger where tgname like 'payment_%_no_update';
-- select count(*) from pg_class where relname like 'payment_%' and relrowsecurity;
