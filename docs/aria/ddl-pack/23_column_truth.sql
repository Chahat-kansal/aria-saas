-- APPLIED 26 Dec 2026 (migration 20261226065446_finish_1_super_tiktok_bas_supplier_paid): blocks 1, 2 and 4 (3 is not needed: a sent invoice is kept in audit_logs and refused the second time; 5 is warehouse, parked).
-- DDL-PACK · 23 · COLUMN-TRUTH — columns the code needs and the database does not have
-- PROPOSED. NOT APPLIED. Written by the COLUMN-TRUTH run (24 Dec 2026); RULE 10a — Claude applies after founder yes.
-- Read live on 24 Dec 2026 (project nxfzippunqvqsvkmwtjv). Each block stands alone: apply any one without the others.
-- After applying one: refresh scripts/db-shape (snapshot.sql, build-snapshot.ts) and take its lines out of known.json.

-- 1 · BAS "Mark as reviewed" (and 'amended'). MONEY RECORDS. Today the button answers "not switched on yet".
--     The live check allows draft / submitted / lodged. 'submitted' is not used in its place: it reads as "sent to the ATO".
alter table public.bas_drafts drop constraint if exists bas_drafts_status_check;
alter table public.bas_drafts add constraint bas_drafts_status_check
  check (status = any (array['draft','reviewed','submitted','lodged','amended']));
alter table public.bas_drafts add column if not exists reviewed_at timestamptz;
-- THEN in src/app/api/agents/bas/draft/[id]/route.ts: remove the 409 line and set updates.reviewed_at when reviewed.
-- ROLLBACK: the first two statements with the old three values (only while no row uses the new ones); drop column reviewed_at.

-- 2 · Supplier talks: what happened, and what was really saved. Today 'won' / 'lost' save and these two are reported as not saved.
alter table public.supplier_negotiation_briefs add column if not exists outcome_notes text;
alter table public.supplier_negotiation_briefs add column if not exists actual_saving_achieved numeric check (actual_saving_achieved >= 0);
-- THEN in src/app/api/agents/negotiation/briefs/[id]/route.ts: write both instead of listing them in not_saved.
-- ROLLBACK: drop the two columns.

-- 3 · Remember which invoices went to Xero. MONEY. Without it, sending the same invoice twice makes two in Xero.
alter table public.invoices add column if not exists xero_invoice_id text;
-- CODE IT UNLOCKS: src/app/api/invoices/[id]/xero/route.ts (already written). Add a "already sent" check there at the same time.
-- ROLLBACK: alter table public.invoices drop column xero_invoice_id;

-- 4 · Switch a supplier off without deleting it. Today that answers with an error.
alter table public.pos_suppliers add column if not exists is_active boolean not null default true;
-- THEN: supplier pickers should leave out is_active = false.
-- ROLLBACK: alter table public.pos_suppliers drop column is_active;

-- 5 · A note on a pallet or carton (warehouse is parked). Today the note is reported as not saved.
alter table public.warehouse_lpn add column if not exists notes text;
-- ROLLBACK: alter table public.warehouse_lpn drop column notes;

-- 6 · NOT PROPOSED, on purpose: business_subscriptions.reels_stripe_item_id and increment_reel_invoice(). They would make
--     /api/billing/reels-usage charge a business through Stripe for each reel. Nothing calls that route. Charging
--     customers is a decision for you, not a repair.
