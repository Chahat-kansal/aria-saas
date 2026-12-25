export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

import { allRowsFor } from '@/lib/pos/read-all'
import { isSoldOut, isStockTracked } from '@/lib/products/availability'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { userCanUseBusiness } from '@/lib/auth/get-bid'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// M21 — the product ids in the terminal's cart, plus an optional business. Ids are accepted as
// string or number: this is the till, and a suggestion box must never fail over an id's type.
const PosSuggestionsBody = z.object({
  cart_item_ids: z.array(zId).nullish(),
  business_id: zId.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, PosSuggestionsBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const cart_item_ids = (body.cart_item_ids ?? []) as string[];
  // FIX-SECURITY-LEFTOVERS-1 (20 Dec 2026) — a caller-supplied business_id must be one this user can
  // use (owner or POS staff). Previously safe only because the RLS reads below return nothing for a
  // foreign id; the explicit check is what the authz-shape rail (src/lib/api/authz-shape-rule.ts)
  // requires of every `<supplied id> ?? getBid()`. Every in-repo caller omits business_id.
  if (body.business_id && !(await userCanUseBusiness(user.id, String(body.business_id)))) {
    return NextResponse.json({ error: 'Business not found' }, { status: 404 });
  }
  const business_id = body.business_id ?? await getBid(supabase, user.id);

  if (!business_id || cart_item_ids.length === 0) return NextResponse.json({ suggestions: [] });

  // Find sales that contain at least one of the cart items
  const { data: coSales } = await supabase
    .from('pos_sale_items')
    .select('sale_id')
    .in('product_id', cart_item_ids)
    .limit(200);

  if (!coSales?.length) return NextResponse.json({ suggestions: [] });

  const saleIds = [...new Set(coSales.map(s => s.sale_id))];

  // Find other products purchased in those same sales
  // FIX-NINE-1 — ids go in the list bare: quoted with ' they are not valid uuids and the database refused the whole read.
  const { data: coItems, error: coErr } = await supabase
    .from('pos_sale_items')
    .select('product_id, quantity')
    .in('sale_id', saleIds)
    .not('product_id', 'in', `(${cart_item_ids.join(',')})`)
    .limit(500);
  if (coErr) return NextResponse.json({ error: coErr.message }, { status: 500 });

  // Count frequency
  const freq: Record<string, number> = {};
  for (const item of coItems ?? []) {
    freq[item.product_id] = (freq[item.product_id] ?? 0) + (item.quantity ?? 1);
  }

  const topIds = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => id);
  if (topIds.length === 0) return NextResponse.json({ suggestions: [] });

  // Get product details for top suggestions
  const { data: products } = await allRowsFor(topIds, some => supabase
    .from('pos_products')
    .select('id, name, price, stock_quantity, track_stock, track_inventory, status, is_active')
    .in('id', some)
    .eq('business_id', business_id)
    .eq('is_active', true).order('id'));

  const inStock = (products ?? []).filter(p => !isSoldOut(p) && (!isStockTracked(p) || (p.stock_quantity ?? 0) > 0));

  const suggestions = inStock.slice(0, 3).map(p => ({
    id: p.id,
    name: p.name,
    price: p.price,
    frequency: freq[p.id] ?? 0,
  }));

  return NextResponse.json({ suggestions });
}

export const POST = withErrorCapture('aria/pos-suggestions', _POST)
