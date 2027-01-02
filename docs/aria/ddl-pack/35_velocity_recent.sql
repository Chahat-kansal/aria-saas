-- 35 — VELOCITY-RECENT (M115). DRAFT, NOT APPLIED. Only the founder decides.
-- In plain words: sales speed is now an average over every sale since the first one (264 days at Sip), so a product that stopped selling
-- months ago keeps a reorder level and is never called dead. This adds a second function that looks at the last N days up to the last sale
-- (90 by default), still lists every product that ever sold (with 0 when it no longer does), and leaves returned items out of the money.
-- Nothing is changed or removed: velocity_aggregate stays. The code uses this one when it is there and the old one when it is not.
-- Undo: drop function public.velocity_aggregate_recent(uuid, int);

create or replace function public.velocity_aggregate_recent(p_business uuid, p_days int default 90)
returns table (
  product_id uuid, product_name text, units numeric, this_half numeric, base_half numeric, revenue numeric,
  win_start timestamptz, win_end timestamptz
)
language sql stable security definer set search_path = public as $$
  with completed as (
    select si.product_id, si.product_name,
           (coalesce(si.quantity,0) - coalesce(si.returned_quantity,0))::numeric as net,
           case when coalesce(si.quantity,0) > 0
             then coalesce(si.line_total,0)::numeric * (si.quantity - coalesce(si.returned_quantity,0)) / si.quantity
             else coalesce(si.line_total,0)::numeric end as line_total,
           s.created_at
    from pos_sale_items si
    join pos_sales s on s.id = si.sale_id
    where si.business_id = p_business and s.status = 'completed' and si.product_id is not null
  ),
  ends as (select min(created_at) as first_sale, max(created_at) as we from completed),
  win as (select greatest(first_sale, we - make_interval(days => p_days)) as ws, we from ends),
  mid as (select ws + (we - ws)/2 as wm from win)
  select c.product_id,
         max(c.product_name),
         coalesce(sum(c.net) filter (where c.created_at >= (select ws from win)), 0),
         coalesce(sum(c.net) filter (where c.created_at >= (select wm from mid)), 0),
         coalesce(sum(c.net) filter (where c.created_at >= (select ws from win) and c.created_at < (select wm from mid)), 0),
         coalesce(sum(c.line_total) filter (where c.created_at >= (select ws from win)), 0),
         (select ws from win), (select we from win)
  from completed c
  group by c.product_id;
$$;

revoke all on function public.velocity_aggregate_recent(uuid, int) from public, anon, authenticated;
grant execute on function public.velocity_aggregate_recent(uuid, int) to service_role;
