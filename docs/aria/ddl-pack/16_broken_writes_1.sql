-- APPLIED 26 Dec 2026 (migration 20261226065446_finish_1_super_tiktok_bas_supplier_paid): blocks 1, 2 and 3.
-- DDL-PACK · 16 · BROKEN-WRITES-1 — the writes that cannot be fixed in code
-- PROPOSED. NOT APPLIED. Written by the BROKEN-WRITES-1 run (23 Dec 2026); RULE 10a — Claude applies after founder yes.
-- Every constraint and index name below was read live on 23 Dec 2026 (project nxfzippunqvqsvkmwtjv).
-- Each block stands alone: apply any one without the others.

-- 1 · TikTok connections (B23). Until this lands the TikTok sign-in answers "could not be saved yet".
--     CODE IT UNLOCKS: src/app/api/social/callback/tiktok/route.ts (already written; works as soon as this is live).
alter table public.social_connections drop constraint if exists social_connections_platform_check;
alter table public.social_connections add constraint social_connections_platform_check
  check (platform = any (array['instagram','facebook','google_business','tiktok']));
-- ROLLBACK: the same two statements without 'tiktok' (only while no tiktok row exists).

-- 2 · Super for more than one staff member per quarter. MONEY.
--     Two unique keys exist: (business_id, staff_member_id, period_start) — right — and
--     (business_id, period_start), which refuses every staff member after the first. The BAS agent now names the
--     people it could not record in the draft's "gaps"; this is what makes them save.
--     Find the exact name first; it must be the TWO-column key:
--       select conname, pg_get_constraintdef(oid) from pg_constraint
--       where conrelid = 'public.super_obligations'::regclass and contype = 'u';
do $$
declare c text;
begin
  select conname into c from pg_constraint
  where conrelid = 'public.super_obligations'::regclass and contype = 'u'
    and pg_get_constraintdef(oid) = 'UNIQUE (business_id, period_start)';
  if c is not null then execute format('alter table public.super_obligations drop constraint %I', c); end if;
end $$;
-- ROLLBACK: alter table public.super_obligations add constraint super_obligations_business_id_period_start_key unique (business_id, period_start);
--           (fails once two staff members share a quarter — which is the point of dropping it).

-- 3 · CSV product imports say where they came from. Today a plain CSV is stored as 'shopfront', with the real
--     label in unmatched_jsonb.source_label.
alter table public.pos_migrations drop constraint if exists pos_migrations_source_check;
alter table public.pos_migrations add constraint pos_migrations_source_check
  check (source = any (array['shopfront','square','lightspeed','custom_csv']));
-- THEN in src/app/api/pos/migrate/route.ts: add 'custom_csv' to the allowed list beside 'shopfront'.
-- ROLLBACK: the same two statements without 'custom_csv'.

-- 4 · OPTIONAL — a real no-show status. Works today without it (cancelled + cancellation_reason 'no_show',
--     lib/bookings/no-show.ts). Apply only together with a change to that one file.
-- alter table public.bookings drop constraint if exists bookings_status_check;
-- alter table public.bookings add constraint bookings_status_check
--   check (status = any (array['pending','confirmed','completed','cancelled','no_show']));

-- 5 · NOT PROPOSED, on purpose. A full unique index on pos_products (business_id, sku) / (business_id, barcode)
--     would let imports use a plain upsert, but it fails if a business has two products sharing a code, and it
--     would then refuse the owner's next edit. lib/db/upsert-by-key.ts does the job without it.
