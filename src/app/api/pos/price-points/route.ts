export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), outlet_id: z.string().optional(), product_id: z.string().optional() }).passthrough()

// LIVE-REPAIR-5 A1 — PATCH used to `.update(body)`, so a request could rewrite id or created_at,
// or move the price point onto ANOTHER business's product via product_id. Writable columns are the
// live pos_price_points columns (information_schema, 18 Dec 2026) minus id and created_at; any
// product_id written (PATCH or POST) must be one of the caller's own products.
const PRICE_POINT_WRITABLE = [
  'product_id', 'outlet_id', 'price_set_name', 'quantity', 'price', 'cost', 'margin_percent',
  'price_set_id', 'price_cents', 'cost_cents', 'margin_pct',
] as const
const PricePointBody = z.object({
  product_id: zId.nullish(),
  outlet_id: zId.nullish(),
  price_set_name: z.string().nullish(),
  quantity: zNumeric.nullish(),
  price: zNumeric.nullish(),
  cost: zNumeric.nullish(),
}).passthrough()

async function _GET(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const product_id = searchParams.get('product_id');
  const outlet_id  = searchParams.get('outlet_id');

  // SECURITY-CRITICAL-3 — this previously had no business scoping at all: omitting both query
  // params returned every tenant's cost/margin/pricing data in one call. pos_price_points has no
  // business_id column of its own (same as PATCH/DELETE below), so scope via the product
  // relationship — only ever return rows for products the caller's own business owns.
  if (product_id) {
    const { data: prod } = await supabase.from('pos_products').select('id').eq('id', product_id).eq('business_id', bid).maybeSingle();
    if (!prod) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { data: ownProducts } = await allRows(supabase.from('pos_products').select('id').eq('business_id', bid).order('id'));
  const ownProductIds = (ownProducts ?? []).map(p => p.id);
  if (ownProductIds.length === 0) return NextResponse.json({ price_points: [] });

  let query = supabase.from('pos_price_points').select('*').in('product_id', ownProductIds).order('quantity');
  if (product_id) query = query.eq('product_id', product_id);
  if (outlet_id)  query = query.eq('outlet_id', outlet_id);

  const { data, error } = await query;
  if (error) {
    if (error.code === '42P01') return NextResponse.json({ price_points: [] }); // table not yet created
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ price_points: data ?? [] });
}

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, PricePointBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data as Record<string, any>;
  const { product_id, outlet_id, price_set_name, quantity, price, cost } = body;
  if (!product_id || !quantity || !price) return NextResponse.json({ error: 'product_id, quantity, price required' }, { status: 400 });

  // LIVE-REPAIR-5 A1 — the product must be the caller's own.
  const { data: ownProd, error: ownErr } = await supabase.from('pos_products').select('id').eq('id', product_id).eq('business_id', bid).maybeSingle();
  if (ownErr) return NextResponse.json({ error: ownErr.message }, { status: 500 });
  if (!ownProd) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const margin_percent = cost && price > 0 ? ((price - cost) / price) * 100 : null;

  const { data, error } = await supabase.from('pos_price_points').insert({
    product_id, outlet_id: outlet_id ?? null,
    price_set_name: price_set_name ?? 'Default Price Set',
    quantity: parseInt(quantity), price: parseFloat(price),
    cost: cost ? parseFloat(cost) : null, margin_percent,
  }).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ price_point: data });
}

async function _PATCH(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  // pos_price_points has no business_id column — verify ownership via product relationship.
  const { data: pp } = await supabase.from('pos_price_points').select('product_id').eq('id', id).maybeSingle();
  if (!pp) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data: prod } = await supabase.from('pos_products').select('id').eq('id', pp.product_id).eq('business_id', bid).maybeSingle();
  if (!prod) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const parsed = await validateBody(req, PricePointBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, any>;
  const body: Record<string, any> = {};
  for (const k of PRICE_POINT_WRITABLE) if (k in raw) body[k] = raw[k];
  if (body.price && body.cost) {
    body.margin_percent = ((body.price - body.cost) / body.price) * 100;
  }
  if (Object.keys(body).length === 0) return NextResponse.json({ error: 'No writable fields' }, { status: 400 });

  // LIVE-REPAIR-5 A1 — a new product_id must also be one of the caller's own products.
  if ('product_id' in body && body.product_id !== pp.product_id) {
    const { data: target, error: tErr } = await supabase.from('pos_products').select('id').eq('id', body.product_id).eq('business_id', bid).maybeSingle();
    if (tErr) return NextResponse.json({ error: tErr.message }, { status: 500 });
    if (!target) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { error } = await supabase.from('pos_price_points').update(body).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

async function _DELETE(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  // pos_price_points has no business_id column — verify ownership via product relationship.
  const { data: pp } = await supabase.from('pos_price_points').select('product_id').eq('id', id).maybeSingle();
  if (!pp) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data: prod } = await supabase.from('pos_products').select('id').eq('id', pp.product_id).eq('business_id', bid).maybeSingle();
  if (!prod) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { error } = await supabase.from('pos_price_points').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withBusinessContext('pos/price-points', _GET)
export const POST = withBusinessContext('pos/price-points', _POST)
export const PATCH = withBusinessContext('pos/price-points', _PATCH)
export const DELETE = withBusinessContext('pos/price-points', _DELETE)
