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
