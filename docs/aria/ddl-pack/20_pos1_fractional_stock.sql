-- POS-1 DRAFT — NOT RUN. Needs the owner's yes; the lead applies it (RULE 10a).
-- WHY: stock and sold quantities are whole numbers. 0.35 kg of ham cannot be sold, and a coffee that uses 18 g of beans takes
-- nothing (or a whole unit: the function floors) off the beans. Weighed items on sale today: 0 (read 23 Dec 2026).
-- WHAT: four columns become numeric(12,3). Existing whole numbers keep their value. Every write locks these tables: run it closed.
-- Read live first: pos_products.current_stock is GENERATED from stock_quantity; two aria_tenant views read the columns;
-- no index or trigger names them.
begin;
set local lock_timeout = '5s';

-- 1. the two views (security_barrier, read by aria_tenant_reader): kept word for word, put back in step 4.
create temp table _v on commit drop as
  select n.nspname s, c.relname v, pg_get_viewdef(c.oid) def from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind = 'v' and n.nspname = 'aria_tenant' and c.relname in ('inventory', 'sale_items');
do $$ declare r record; begin
  if (select count(*) from _v) <> 2 then raise exception 'expected 2 views, found %', (select count(*) from _v); end if;
  for r in select * from _v loop execute format('drop view %I.%I', r.s, r.v); end loop;
end $$;

-- 2. columns
alter table public.pos_products drop column current_stock;
alter table public.pos_products alter column stock_quantity type numeric(12,3);
alter table public.pos_products add column current_stock numeric(12,3) generated always as (stock_quantity) stored;
alter table public.pos_outlet_inventory alter column items_on_hand type numeric(12,3);
alter table public.pos_sale_items alter column quantity type numeric(12,3), alter column returned_quantity type numeric(12,3);

-- 3. the function no longer floors. Its return type changes, so it is dropped and its grants are given again.
drop function public.decrement_stock_quantity(uuid, numeric);
create function public.decrement_stock_quantity(p_product_id uuid, p_amount numeric) returns numeric
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v_new numeric;
begin
  update public.pos_products set stock_quantity = greatest(0, coalesce(stock_quantity, 0) - p_amount)
   where id = p_product_id returning stock_quantity into v_new;
  return v_new;
end $f$;
revoke all on function public.decrement_stock_quantity(uuid, numeric) from public, anon, authenticated;
grant execute on function public.decrement_stock_quantity(uuid, numeric) to service_role;

-- 4. views back
do $$ declare r record; begin
  for r in select * from _v loop
    execute format('create view %I.%I with (security_barrier = true) as %s', r.s, r.v, r.def);
    execute format('grant select on %I.%I to aria_tenant_reader', r.s, r.v);
  end loop;
end $$;
commit;

-- CHECK: 5 rows, all numeric
-- select table_name, column_name, data_type from information_schema.columns where table_schema='public' and (table_name, column_name) in
--  (('pos_products','stock_quantity'),('pos_products','current_stock'),('pos_outlet_inventory','items_on_hand'),('pos_sale_items','quantity'),('pos_sale_items','returned_quantity'));

-- THE CODE THAT FOLLOWS (after it is applied, not before):
--  1. create-sale.ts recipe step: call the function with supabaseAdmin (the signed-in client may not run it, so nothing is taken today),
--     deduct quantity / serves * sold, and write a stock movement per ingredient. Void and refund put the same amount back.
--  2. The till: a weighed item asks for the weight (or reads a price barcode, POS-2) and sells kg x price_per_kg; the receipt shows both.
--  3. Whole-number checks to loosen: verify-order MAX_QTY (stay whole online), the stocktake and transfer screens, the quantity stepper.
--  4. decrement_outlet_inventory(…, integer) has no caller for fractions; adjustOutletStock already sends a number.
