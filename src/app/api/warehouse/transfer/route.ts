export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { upsertByKey } from '@/lib/db/upsert-by-key'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await req.json();
  const { business_id, item_id, from_location_id, to_location_id, quantity, notes } = body;
  if (!business_id || !item_id || !to_location_id || !quantity) {
    return NextResponse.json({ error: 'business_id, item_id, to_location_id, quantity required' }, { status: 400 });
  }

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Update item location
  const { error: locErr } = await upsertByKey(supabase, 'warehouse_item_locations', [{ business_id, item_id, location_id: to_location_id }], { key: ['business_id', 'item_id'] });
  if (locErr) return NextResponse.json({ error: 'The move was not saved: ' + locErr.message }, { status: 500 });

  // Log movement
  const { data: prod, error: prodErr } = await supabase.from('pos_products').select('stock_quantity').eq('id', item_id).eq('business_id', business_id).maybeSingle();
  // With no count read, the line is left out rather than saying the shelf holds 0.
  const { error: moveErr } = prod == null ? { error: prodErr ?? { message: 'product not found' } } : await supabase.from('stock_movements').insert({
    business_id, item_id,
    movement_type: 'transfer',
    quantity_added: 0,
    new_stock: Number(prod.stock_quantity ?? 0), // NOT NULL — a move between shelves leaves the total as it is
    notes: notes ?? `Transfer to location ${to_location_id}${from_location_id ? ` from ${from_location_id}` : ''}`,
  });
  if (moveErr) console.error('[warehouse/transfer] movement not logged:', moveErr.message);

  return NextResponse.json({ ok: true, movement_logged: !moveErr });
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const business_id = searchParams.get('business_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data } = await supabase.from('stock_movements')
    .select('*')
    .eq('business_id', business_id)
    .eq('movement_type', 'transfer')
    .order('created_at', { ascending: false })
    .limit(50);

  return NextResponse.json({ transfers: data ?? [] });
}

export const GET = withErrorCapture('warehouse/transfer', _GET)
export const POST = withErrorCapture('warehouse/transfer', _POST)
