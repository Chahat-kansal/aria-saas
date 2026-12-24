-- NOT NEEDED since FEAT-186 (24 Dec 2026), kept for the record: src/lib/inventory/bill-checks.ts keeps the keyed fingerprints in agent_settings ('supplier_bank_seen').
-- Applying it is harmless and does nothing: no code reads it.
-- DDL-PACK · 16 · GAPS-1 — remember the bank details last seen on each supplier's bills
-- PROPOSED. NOT APPLIED. Written by the GAPS-1 run (23 Dec 2026); RULE 10a — Claude applies after founder yes.
--
-- WHY: a bill whose bank details differ from the last one is the usual invoice-redirection scam. The check is
-- built and wired to the bill scan (src/lib/inventory/bill-checks.ts), but nothing stores what was seen before.
-- UNTIL APPLIED: the scan says it cannot compare the details yet. It never says they are unchanged.
-- PRIVACY: no BSB, account number or PayID is stored. Each field is a keyed fingerprint (HMAC) plus its last
-- three digits. The key is PAY_SAFE_FINGERPRINT_KEY or ARIA_MASTER_ENCRYPTION_KEY on the server; without one,
-- nothing is written and the scan says so.
-- REUSE CHECK: payment_destination_confirmations (DDL-PAY-SAFE-1.sql, also not applied) records an owner's
-- phone confirmation of a destination. This records what a bill SHOWED. Different facts, kept apart.
-- ROLLBACK: drop table public.supplier_payment_seen;

begin;
create table if not exists public.supplier_payment_seen (
  business_id  uuid not null references public.businesses(id) on delete cascade,
  supplier_id  uuid not null references public.pos_suppliers(id) on delete cascade,
  -- { "bsb": { "fp": "<hmac hex>", "mask": "•••123" }, … }
  fields       jsonb not null check (jsonb_typeof(fields) = 'object' and pg_column_size(fields) < 2000),
  bill_key     text not null check (length(bill_key) <= 200),
  seen_at      timestamptz not null default now(),
  primary key (business_id, supplier_id)
);
create index if not exists supplier_payment_seen_supplier_idx on public.supplier_payment_seen (supplier_id);
alter table public.supplier_payment_seen enable row level security;
-- No policy: server only. An owner never needs to read a fingerprint.
revoke all on public.supplier_payment_seen from anon, authenticated;
commit;

-- VERIFY (expect 1 row, rls true)
-- select relname, relrowsecurity from pg_class where relname = 'supplier_payment_seen';
