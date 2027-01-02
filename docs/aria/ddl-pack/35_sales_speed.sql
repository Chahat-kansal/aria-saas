-- SALES-SPEED (M115) — how fast each product sells NOW. Adds one read-only function. No table, no data and no existing function is changed:
-- velocity_aggregate stays as it is, so the version of Aria that is live while this is applied keeps working.
--
-- velocity_aggregate averages over every sale there has ever been, so a product that stopped selling in June still looks active in January, and one
-- that never sold is not there at all. This looks at the last p_days up to the shop's LAST sale (not up to today: a shop back from a holiday has
-- not stopped selling everything), and lists what is on sale and did not sell.
create or replace function public.sales_speed(p_business uuid, p_days integer default 56)
returns table (product_id uuid, product_name text, units numeric, this_half numeric, base_half numeric, revenue numeric,
               first_sale timestamptz, last_sale timestamptz, added timestamptz, win_start timestamptz, win_end timestamptz)
language sql stable security definer set search_path to 'public'
as $function$
  with edge as (
    select min(s.created_at) as first_at, max(s.created_at) as last_at
    from pos_sales s where s.business_id = p_business and s.status = 'completed'
  ),
  win as (
    select greatest(first_at, last_at - make_interval(days => greatest(p_days, 2))) as ws, last_at as we from edge where last_at is not null
  ),
  line as (
    select si.product_id, si.product_name, s.created_at,
           (coalesce(si.quantity, 0) - coalesce(si.returned_quantity, 0))::numeric as net,
           -- what came back takes its money with it
           case when coalesce(si.quantity, 0) = 0 then 0
                else coalesce(si.line_total, 0) * (si.quantity - coalesce(si.returned_quantity, 0)) / si.quantity end::numeric as money
    from pos_sale_items si join pos_sales s on s.id = si.sale_id
    where s.business_id = p_business and s.status = 'completed' and si.product_id is not null
  ),
  sold as (
    select l.product_id, max(l.product_name) as product_name,
           coalesce(sum(l.net) filter (where l.created_at >= w.ws), 0) as units,
           coalesce(sum(l.net) filter (where l.created_at >= w.ws + (w.we - w.ws) / 2), 0) as this_half,
           coalesce(sum(l.net) filter (where l.created_at >= w.ws and l.created_at < w.ws + (w.we - w.ws) / 2), 0) as base_half,
           coalesce(sum(l.money) filter (where l.created_at >= w.ws), 0) as revenue,
           min(l.created_at) as first_sale, max(l.created_at) as last_sale
    from line l cross join win w group by l.product_id
  )
  select p.id, coalesce(p.name, x.product_name), coalesce(x.units, 0), coalesce(x.this_half, 0), coalesce(x.base_half, 0), coalesce(x.revenue, 0),
         x.first_sale, x.last_sale, p.created_at, w.ws, w.we
  from pos_products p cross join win w left join sold x on x.product_id = p.id
  where p.business_id = p_business and (x.units > 0 or (p.is_active is not false and p.deleted_at is null));
$function$;

revoke execute on function public.sales_speed(uuid, integer) from public, anon, authenticated;
grant execute on function public.sales_speed(uuid, integer) to service_role;
