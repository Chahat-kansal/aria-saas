export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { noted } from '@/lib/db/saved'
import { countedUpdate, toCountItem } from '@/lib/warehouse/cycle-count-row'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { business_id, counts } = await req.json();
  // counts: [{ id: cycle_count_row_id, item_id, counted_qty }]
  if (!business_id || !Array.isArray(counts)) return NextResponse.json({ error: 'business_id and counts required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const results = [];
  for (const c of counts) {
    if (c.counted_qty === null || c.counted_qty === undefined) continue;

    // Get expected
    const { data: stored, error: rowErr } = await supabase.from('warehouse_cycle_counts').select('*').eq('id', c.id).eq('business_id', business_id).maybeSingle();
    if (rowErr) return NextResponse.json({ error: rowErr.message, results }, { status: 500 });
    if (!stored) continue;
    const row = toCountItem(stored);
    const { variance, update } = countedUpdate(row, Number(c.counted_qty));

    // Update cycle count record
    const { error: countErr } = await supabase.from('warehouse_cycle_counts')
      .update(update)
      .eq('id', c.id).eq('business_id', business_id);
    if (countErr) return NextResponse.json({ error: 'A count was not saved: ' + countErr.message, results }, { status: 500 });

    // Update actual stock
    const { error: stockErr } = await supabase.from('pos_products')
      .update({ stock_quantity: c.counted_qty })
      .eq('id', row.item_id)
      .eq('business_id', business_id);
    if (stockErr) return NextResponse.json({ error: 'The count was saved, but stock was not changed: ' + stockErr.message, results }, { status: 500 });

    // Log movement if variance
    if (variance !== 0) {
      noted(await supabase.from('stock_movements').insert({
        business_id,
        item_id: row.item_id,
        movement_type: 'cycle_count',
        quantity_added: variance,
        new_stock: c.counted_qty,
        notes: `Cycle count adjustment: ${variance > 0 ? '+' : ''}${variance}`,
      }), 'stock_movements insert');
    }

    results.push({ id: c.id, item_id: row.item_id, variance });
  }

  return NextResponse.json({ ok: true, results });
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

  const status = searchParams.get('status') ?? 'pending';
  const { data, error: readErr } = await supabase.from('warehouse_cycle_counts')
    .select('*')
    .eq('business_id', business_id)
    .in('status', status === 'pending' ? ['scheduled', 'in_progress'] : [status])
    .order('scheduled_date', { ascending: false })
    .limit(100);
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });

  return NextResponse.json({ items: (data ?? []).map(toCountItem) });
}

export const GET = withErrorCapture('warehouse/cycle-count/submit', _GET)
export const POST = withErrorCapture('warehouse/cycle-count/submit', _POST)
