export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { captureReceiptCost } from '@/lib/inventory/resolve-cost'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — received purchase-order lines. Rows stay unknown: the loop skips a row it cannot use,
// and the handler keeps its own 'order_id and items required'.
const ReceiveBody = z.object({
  order_id: z.string().nullish(),
  items: z.array(z.unknown()).nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ReceiveBody);
  if ('error' in parsed) return parsed.error;
  const { order_id, items } = parsed.data;
  if (!order_id || !items?.length) return NextResponse.json({ error: 'order_id and items required' }, { status: 400 });

  // Verify business ownership
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle();
  let bid: string | null = active?.business_id ?? null;
  if (!bid) {
    const { data } = await supabase.from('businesses').select('id').eq('user_id', user.id).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
    bid = data?.id ?? null;
  }
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });

  // SECURITY-CRITICAL-1 — order_id ownership was previously only checked (implicitly, via a filter
  // that silently matches 0 rows on mismatch) on the final status update AFTER the loop below had
  // already read/written pos_purchase_order_items by item.line_id alone. Verify up front so every
  // item.line_id used below is scoped to an order this business actually owns (BUG-HUNT-1 Tier 0.3).
  const { data: order } = await supabase.from('pos_purchase_orders').select('id').eq('id', order_id).eq('business_id', bid).maybeSingle();
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  // Fetch primary outlet once (reused across all items)
  const { data: outlet } = await supabase
    .from('pos_outlets').select('id').eq('business_id', bid).limit(1).maybeSingle();

  // COLUMN-TRUTH — every write below used to drop its error, so a refused stock change still answered ok.
  // What did not save is named in the reply. The order is still closed: a second try would add the good lines twice.
  const problems: string[] = [];
  const saved = (res: { error: { message: string } | null }, what: string): boolean => {
    if (!res.error) return true;
    console.error('[orders/receive]', what, res.error.message);
    problems.push(what);
    return false;
  };

  try {
    for (const item of items as Array<{
      line_id?: string; product_id: string; received_qty: number;
      expiry_date?: string | null; quantity_ordered?: number; unit_cost?: number | null;
    }>) {
      if (!item.product_id || !item.received_qty) continue;

      // 1. Update pos_products.stock_quantity — atomic increment
      const { data: prod } = await supabase.from('pos_products')
        .select('id, name').eq('id', item.product_id).eq('business_id', bid).maybeSingle();
      const label = (prod?.name as string | undefined) ?? 'one line';
      if (!prod) problems.push('a product on this order was not found, so its stock was not changed');
      if (prod) {
        // SECURITY-P5 Tier 2 — `prod` above already verified item.product_id belongs to bid;
        // supabaseAdmin keeps this RPC callable after EXECUTE is revoked from anon/authenticated.
        saved(await supabaseAdmin.rpc('increment_numeric', { p_table: 'pos_products', p_id: item.product_id, p_column: 'stock_quantity', p_amount: item.received_qty }), `stock for ${label}`);
      }

      // 2. Update pos_outlet_inventory.items_on_hand — atomic increment
      if (outlet && prod) {
        const { data: inv, error: invErr } = await supabase.from('pos_outlet_inventory')
          .select('id')
          .eq('product_id', item.product_id).eq('outlet_id', outlet.id).maybeSingle();
        if (invErr) {
          saved({ error: invErr }, `location stock for ${label}`);
        } else if (inv) {
          // SECURITY-P5 Tier 2 — inv above already scoped to this outlet (itself scoped to bid);
          // supabaseAdmin keeps this RPC callable after EXECUTE is revoked from anon/authenticated.
          saved(await supabaseAdmin.rpc('increment_numeric', { p_table: 'pos_outlet_inventory', p_id: inv.id, p_column: 'items_on_hand', p_amount: item.received_qty }), `location stock for ${label}`);
          const { error: touchErr } = await supabase.from('pos_outlet_inventory').update({ updated_at: new Date().toISOString() }).eq('id', inv.id);
          if (touchErr) console.error('[orders/receive] updated_at:', touchErr.message);
        } else {
          saved(await supabase.from('pos_outlet_inventory').insert({
            business_id: bid, outlet_id: outlet.id, product_id: item.product_id,
            items_on_hand: item.received_qty, items_reorder_level: 5,
            items_reorder_amount: 10, updated_at: new Date().toISOString(),
          }), `location stock for ${label}`);
        }

        // INV-COST-1 — CAPTURE-ON-RECEIVE: write the REAL receipt unit cost (from the payload, else the PO
        // line's unit_cost) onto item_cost/last_item_cost. Only writes a positive cost; never fabricates.
        let unitCost = item.unit_cost ?? null;
        if ((unitCost == null || unitCost <= 0) && item.line_id) {
          // SECURITY-CRITICAL-1 — scoped to the already-verified order_id, not id alone.
          const { data: poLine } = await supabase.from('pos_purchase_order_items').select('unit_cost').eq('id', item.line_id).eq('order_id', order_id).maybeSingle();
          unitCost = poLine?.unit_cost ?? null;
        }
        await captureReceiptCost(supabase, { businessId: bid, outletId: outlet.id, productId: item.product_id, unitCost });
      }

      // 3. Update pos_purchase_order_items.quantity_received + receive_status
      if (item.line_id) {
        const ordered = item.quantity_ordered ?? item.received_qty;
        const receiveStatus = item.received_qty >= ordered ? 'received'
          : item.received_qty > 0 ? 'partial' : 'not_received';
        // SECURITY-CRITICAL-1 — scoped to the already-verified order_id, not id alone.
        saved(await supabase.from('pos_purchase_order_items')
          .update({ quantity_received: item.received_qty, receive_status: receiveStatus, received_at: new Date().toISOString() })
          .eq('id', item.line_id).eq('order_id', order_id), `the received count for ${label}`);
      }

      // 4. Create pos_product_batches if expiry_date provided
      // A batch must belong to a location (pos_product_batches.outlet_id is NOT NULL), and an alert to a batch.
      if (item.expiry_date && !outlet) problems.push(`the expiry date for ${label} (this business has no location set up)`);
      if (item.expiry_date && outlet && prod) {
        const { data: batch, error: batchErr } = await supabase.from('pos_product_batches').insert({
          business_id: bid,
          outlet_id: outlet.id,
          product_id: item.product_id,
          purchase_order_id: order_id,
          purchase_order_item_id: item.line_id ?? null,
          quantity_received: item.received_qty,
          quantity_remaining: item.received_qty,
          expiry_date: item.expiry_date,
          expiry_tracked: true,
          source: 'purchase_order',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }).select('id').single();

        saved({ error: batchErr }, `the expiry date for ${label}`);

        // 5. Create pos_expiry_alerts if expiry within 60 days
        const daysUntil = Math.ceil(
          (new Date(item.expiry_date).getTime() - Date.now()) / 86400000
        );
        if (batch && daysUntil > 0 && daysUntil <= 60) {
          const alertType = daysUntil <= 7 ? 'critical'
            : daysUntil <= 14 ? 'expiring_soon'
            : daysUntil <= 30 ? 'expiring_this_month' : 'expiring_in_60_days';
          saved(await supabase.from('pos_expiry_alerts').insert({
            business_id: bid,
            batch_id: batch.id,
            product_id: item.product_id,
            alert_type: alertType,
            days_until_expiry: daysUntil,
            quantity_at_risk: item.received_qty,
            message: `Stock expiring in ${daysUntil} days — ${item.received_qty} units at risk`,
            acknowledged: false,
            created_at: new Date().toISOString(),
          }), `the expiry alert for ${label}`);
          // Aria Brain — expiry alert (fire-and-forget)
          import('@/lib/aria/brain').then(({ ariaObserve }) => {
            ariaObserve({ business_id: bid, category: 'expiry', event_type: 'expiry_alert_created', triggered_by: 'order_receive', data: { product_id: item.product_id, product_name: prod.name, days_until_expiry: daysUntil, quantity: item.received_qty } }).catch(() => {})
          }).catch(() => {})
        }
      }
    }

    // Mark order as received
    saved(await supabase.from('pos_purchase_orders')
      .update({ status: 'received', received_at: new Date().toISOString() })
      .eq('id', order_id).eq('business_id', bid), 'the order status');

    return NextResponse.json({ ok: true, items_received: items.length, ...(problems.length ? { problems } : {}) });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[orders/receive]', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const POST = withErrorCapture('pos/orders/receive', _POST)
