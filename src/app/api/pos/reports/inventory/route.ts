export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { allRows } from '@/lib/pos/read-all'
import { isStockTracked } from '@/lib/products/availability'
import { NextResponse } from 'next/server';
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ category: z.string().optional(), search: z.string().optional(), low_stock: z.string().optional(), dead_stock: z.string().optional() }).passthrough()

async function _GET(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const category = searchParams.get('category');

  try {
    let query = supabase
      .from('pos_products')
      .select('id, name, sku, barcode, price, stock_quantity, low_stock_threshold, track_stock, track_inventory, is_active, pos_categories(name, color)')
      .eq('business_id', bid)
      .eq('is_active', true)
      .order('name');

    if (category) query = query.eq('category_id', category);

    const { data: products, error } = await allRows(query.order('id'));
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    // INTEL-COMPUTE-2 — was stock_quantity * cost_price, the stale/unmaintained column pair behind
    // the recurring "parallel warehouse stack" incident. Now sums real pos_outlet_inventory.items_on_hand
    // across outlets and resolves cost via the canonical resolveCostBatch() (outlet actual → last
    // receipt → PO history → catalogue, never fabricated) — the same pattern business-data.ts's
    // getBusinessItems() and warehouse/kpis/route.ts already use. status (out/low/ok) now uses the
    // same real on-hand quantity, not the stale column.
    const [{ data: outletInv, error: stockErr }, costMap] = await Promise.all([
      allRows(supabase.from('pos_outlet_inventory').select('product_id, items_on_hand').eq('business_id', bid).order('id')),
      resolveCostBatch(supabase, bid, null),
    ]);
    if (stockErr) return NextResponse.json({ error: stockErr.message }, { status: 500 });
    // POS-1 — the report page shows units a day, days left, value and a dead-stock mark, and has a search and two
    // filters. This route sent none of them (the page printed NaN) and ignored the filters.
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const sold = new Map<string, number>();
    for (let from = 0; ; from += 1000) {
      const { data: lines, error: linesErr } = await supabase.from('pos_sale_items').select('id, product_id, quantity, pos_sales!inner(status)')
        .eq('business_id', bid).eq('pos_sales.status', 'completed').gte('created_at', since).order('id').range(from, from + 999);
      if (linesErr) return NextResponse.json({ error: linesErr.message }, { status: 500 });
      for (const l of lines ?? []) if (l.product_id && (l.pos_sales as unknown as { status?: string } | null)?.status === 'completed') sold.set(l.product_id as string, (sold.get(l.product_id as string) ?? 0) + (Number(l.quantity) || 0));
      if ((lines ?? []).length < 1000) break;
    }
    const stockByProduct = new Map<string, number>();
    for (const row of outletInv ?? []) {
      const pid = row.product_id as string;
      stockByProduct.set(pid, (stockByProduct.get(pid) ?? 0) + (Number(row.items_on_hand) || 0));
    }

    const rows = (products ?? []).map(p => {
      const onHand = stockByProduct.get(p.id) ?? 0;
      const resolved = costMap.get(p.id);
      const cost = resolved?.cost ?? 0;
      const counted = isStockTracked(p), perDay = (sold.get(p.id) ?? 0) / 30, held = Math.max(0, onHand);
      const days = counted && perDay > 0 ? held / perDay : null;
      return {
        ...p,
        stock_quantity: onHand, // what is on the shelves now, not the old product column
        category: (p.pos_categories as unknown as { name?: string } | null)?.name ?? '—',
        avg_daily: perDay,
        days_of_stock: days,
        value_cost: counted && resolved?.cost == null ? null : held * cost, // null = no cost recorded, never $0
        value_retail: held * (Number(p.price) || 0),
        cover: !counted ? 'unknown' : onHand <= 0 ? 'out' : perDay === 0 ? 'dead' : days! < 3 ? 'critical' : days! < 7 ? 'low' : 'ok',
        cost_price: resolved?.cost ?? null, // the resolved cost this report values stock at; null = not recorded
        stock_value: onHand * cost,
        status: !isStockTracked(p) ? 'untracked'
          : onHand <= 0 ? 'out'
          : onHand <= (p.low_stock_threshold ?? 5) ? 'low'
          : 'ok',
      };
    });

    const total_stock_value = rows.reduce((s, p) => s + p.stock_value, 0);
    const low_count  = rows.filter(p => p.status === 'low').length;
    const out_count  = rows.filter(p => p.status === 'out').length;
    const total_products = rows.length;

    const word = (searchParams.get('search') ?? '').trim().toLowerCase();
    const shown = rows.filter(r => (!word || [r.name, r.sku, r.barcode].some(v => String(v ?? '').toLowerCase().includes(word)))
      && (searchParams.get('low_stock') !== '1' || ['out', 'critical', 'low'].includes(r.cover))
      && (searchParams.get('dead_stock') !== '1' || r.cover === 'dead'));

    return NextResponse.json({ products: shown, total_stock_value, low_count, out_count, total_products });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export const GET = withBusinessContext('pos/reports/inventory', _GET)
