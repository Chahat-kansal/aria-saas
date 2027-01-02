-- MS-SOLID (M57) APPLIED 2 Jan 2027 with the founder's yes, as 20270102012328_sale_atomic; the proof below passed. In plain words: a sale, its lines and its payments are saved in one step. All of them, or nothing.
-- Today they are three writes, and a failure in the middle is put right by voiding the sale. A crash in the middle leaves half a sale until the till asks again.
-- On its own this changes nothing anybody sees: Aria uses it only when ARIA_SALE_ATOMIC=on is set in Vercel. It adds one function; no table, column or row changes.
--
-- HOW: the same rows Aria already sends, given as JSON. Only the columns that were sent are named, so every other column keeps its own default, as today.
--   The same idempotency key twice: the second caller waits for the first, writes nothing, and gets the first sale back with already = true.
--   Every row gets the sale's own business and sale id, whatever was sent.
-- WHO: the server only (service_role). SECURITY INVOKER: even if somebody else were ever allowed to call it, their own row rules would still apply.
--
-- Look first. The two unique indexes must be there (they were on 26 Dec 2026), and no trigger here may depend on another search_path:
--   select indexname, indexdef from pg_indexes where tablename in ('pos_sales','pos_sale_payments') and indexdef ilike '%unique%';
--   select tgrelid::regclass, tgname, tgfoid::regproc from pg_trigger where not tgisinternal and tgrelid in ('public.pos_sales'::regclass,'public.pos_sale_items'::regclass,'public.pos_sale_payments'::regclass);

begin;
set local lock_timeout = '5s';

create or replace function public.write_sale_together(p_sale jsonb, p_items jsonb, p_payments jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_business uuid := (p_sale->>'business_id')::uuid;
  v_key  text := p_sale->>'idempotency_key';
  v_sale jsonb;
  v_cols text;
  v_rows jsonb;
  v_own  jsonb;
begin
  if v_business is null then raise exception 'A sale needs a business.' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'A sale needs at least one line.' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_payments, '[]'::jsonb)) <> 'array' then
    raise exception 'The payments are not a list.' using errcode = '22023';
  end if;

  select string_agg(format('%I', k), ', ') into v_cols from jsonb_object_keys(p_sale) k;
  execute format(
    'insert into public.pos_sales as s (%1$s) select %1$s from jsonb_populate_record(null::public.pos_sales, $1)
     on conflict (business_id, idempotency_key) where idempotency_key is not null do nothing returning to_jsonb(s)', v_cols)
    into v_sale using p_sale;

  if v_sale is null then
    select to_jsonb(s) into v_sale from public.pos_sales s where s.business_id = v_business and s.idempotency_key = v_key;
    if v_sale is null then raise exception 'The sale was not written.' using errcode = '40001'; end if;
    return jsonb_build_object('sale', v_sale, 'already', true);
  end if;

  v_own := jsonb_build_object('sale_id', v_sale->>'id', 'business_id', v_business);

  select jsonb_agg(e || v_own order by n) into v_rows from jsonb_array_elements(p_items) with ordinality t(e, n);
  select string_agg(distinct format('%I', k), ', ') into v_cols from jsonb_array_elements(v_rows) e, jsonb_object_keys(e) k;
  execute format('insert into public.pos_sale_items (%1$s) select %1$s from jsonb_populate_recordset(null::public.pos_sale_items, $1)', v_cols) using v_rows;

  if jsonb_array_length(coalesce(p_payments, '[]'::jsonb)) > 0 then
    select jsonb_agg(e || v_own order by n) into v_rows from jsonb_array_elements(p_payments) with ordinality t(e, n);
    select string_agg(distinct format('%I', k), ', ') into v_cols from jsonb_array_elements(v_rows) e, jsonb_object_keys(e) k;
    execute format('insert into public.pos_sale_payments (%1$s) select %1$s from jsonb_populate_recordset(null::public.pos_sale_payments, $1)', v_cols) using v_rows;
  end if;

  return jsonb_build_object('sale', v_sale, 'already', false);
end $$;

revoke all on function public.write_sale_together(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.write_sale_together(jsonb, jsonb, jsonb) to service_role;
comment on function public.write_sale_together(jsonb, jsonb, jsonb) is 'M57 — one sale with its lines and payments, all or nothing, once per idempotency key. Server only.';

commit;

-- PROOF. Writes nothing that stays: it ends in rollback. It borrows the id of a business that exists. Expect the notice "34 is right".
begin;
do $$
declare
  b uuid := (select id from public.businesses limit 1);
  k text := 'proof-34-' || gen_random_uuid();
  sale jsonb := jsonb_build_object('business_id', b, 'sale_number', 'PROOF-34', 'total_amount', 7.50, 'payment_method', 'cash', 'status', 'completed', 'idempotency_key', k);
  items jsonb := '[{"product_name":"One","quantity":1,"unit_price":5,"line_total":5},{"product_name":"Two","quantity":1,"unit_price":2.5,"line_total":2.5}]';
  pays jsonb := '[{"method":"cash","amount":5,"amount_cents":500,"tip_amount":0,"line_no":1},{"method":"card","amount":2.5,"amount_cents":250,"tip_amount":0,"line_no":2}]';
  one jsonb; two jsonb; v_id uuid;
begin
  one := public.write_sale_together(sale, items, pays);
  two := public.write_sale_together(sale, items, pays);
  v_id := (one->'sale'->>'id')::uuid;
  if (one->>'already')::boolean or not (two->>'already')::boolean or two->'sale'->>'id' <> v_id::text then raise exception '34: the same key made two sales'; end if;
  if (select count(*) from public.pos_sale_items where sale_id = v_id and business_id = b) <> 2 then raise exception '34: lines'; end if;
  if (select sum(amount_cents) from public.pos_sale_payments where sale_id = v_id and business_id = b) <> 750 then raise exception '34: payments'; end if;
  -- A payment that cannot be saved (the same line_no twice) takes the sale and its lines with it.
  begin
    perform public.write_sale_together(sale || jsonb_build_object('idempotency_key', k || '-b'), items, '[{"method":"cash","amount":1,"amount_cents":100,"line_no":1},{"method":"cash","amount":1,"amount_cents":100,"line_no":1}]');
    raise exception '34: a broken sale was saved';
  exception when unique_violation then null; end;
  if exists (select 1 from public.pos_sales where idempotency_key = k || '-b') then raise exception '34: half a sale was left'; end if;
  if has_function_privilege('anon', 'public.write_sale_together(jsonb,jsonb,jsonb)', 'execute') or has_function_privilege('authenticated', 'public.write_sale_together(jsonb,jsonb,jsonb)', 'execute') then
    raise exception '34: somebody other than the server may call it';
  end if;
  raise notice '34 is right';
end $$;
rollback;

-- THEN: set ARIA_SALE_ATOMIC=on in Vercel and redeploy. TO GO BACK: take the setting away; the three writes return. UNDO, after that:
--   drop function if exists public.write_sale_together(jsonb, jsonb, jsonb);
