export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — the stock lines the owner ticked on a scanned receipt. `updates` stays unknown here because
// the handler checks it is a list itself and reads each line loosely. The handler keeps its own messages.
const ReceiptConfirmBody = z.object({
  business_id: z.string().nullish(),
  updates: z.unknown(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ReceiptConfirmBody);
  if ('error' in parsed) return parsed.error;
  const { business_id, updates } = parsed.data;
  if (!business_id || !Array.isArray(updates) || updates.length === 0) {
    return NextResponse.json({ error: 'business_id and updates required' }, { status: 400 });
  }

  const { data: business } = await supabase.from('businesses')
    .select('id, data_source').eq('id', business_id).eq('user_id', user.id).single();
  if (!business) return NextResponse.json({ error: 'Business not found' }, { status: 404 });

  const dataSource = business.data_source ?? 'aria_pos';

  let updated = 0;
  const notSaved: string[] = [];
  const movements = [];

  for (const upd of updates) {
    const { item_id, new_stock, quantity_added } = upd;
    if (!item_id || new_stock == null || quantity_added == null) continue;

    const cost = upd.cost_price_aud != null ? Number(upd.cost_price_aud) : null;
    // `.select('id')`: an update that matches no row is not an error, and used to be counted as a stock change.
    const { data: hit, error } = dataSource === 'square'
      ? await supabase.from('square_items')
        .update({ current_stock: new_stock, ...(cost != null ? { cost_cents: Math.round(cost * 100) } : {}) })
        .eq('id', item_id).eq('business_id', business_id).select('id')
      : await supabase.from('pos_products')
        .update({ stock_quantity: new_stock, ...(cost != null && dataSource === 'aria_pos' ? { cost_price: cost, cost } : {}) })
        .eq('id', item_id).eq('business_id', business_id).select('id');
    if (error) console.error('[receipt-scan/confirm] stock not saved:', error.message);

    if (error || !hit?.length) {
      notSaved.push(String(upd.description ?? 'one line'));
    } else {
      updated++;
      movements.push({ business_id, item_id, quantity_added, new_stock, movement_type: 'receipt_scan' });
    }
  }

  // Auto-create new products from unmatched lines
  const newProducts = (updates as any[]).filter((u: any) => u.create_new && u.description);
  const createdIds: string[] = [];
  for (const np of newProducts) {
    const sku = `RECV-${Date.now()}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
    const { data: created, error: createErr } = await supabase.from('pos_products').insert({
      business_id,
      name: np.description,
      sku,
      stock_quantity: np.quantity ?? 0,
      cost_price: np.cost_price_aud ?? null,
      cost: np.cost_price_aud ?? null,
      price: 0,
      status: 'draft',
      is_active: false,
    }).select('id').single();
    if (createErr) { console.error('[receipt-scan/confirm] product not created:', createErr.message); notSaved.push(String(np.description)); }
    if (created?.id) {
      createdIds.push(created.id);
      movements.push({ business_id, item_id: created.id, quantity_added: np.quantity ?? 0, new_stock: np.quantity ?? 0, movement_type: 'receipt_scan' });
    }
  }

  if (movements.length > 0) {
    const { error: moveErr } = await supabase.from('stock_movements').insert(movements);
    if (moveErr) console.error('[receipt-scan/confirm] movement history not saved:', moveErr.message);
  }

  // Log to activity_log
  await supabase.from('activity_log').insert({
    business_id,
    action_type: 'receipt_scan',
    description: 'Stock-in from receipt scan: ' + updated + ' item' + (updated !== 1 ? 's' : '') + ' updated',
    metadata: { updated_count: updated },
  }).then(r => { if (r.error) console.error('[receipt-scan/confirm] activity_log insert failed:', r.error) });

  const created = createdIds.length; // what was saved, not what was asked for
  return NextResponse.json({ ok: true, updated, created, ...(notSaved.length ? { not_saved: notSaved } : {}) });
}

export const POST = withErrorCapture('aria/receipt-scan/confirm', _POST)
