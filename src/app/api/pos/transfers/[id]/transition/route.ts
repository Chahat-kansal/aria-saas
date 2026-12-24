export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { noted } from '@/lib/db/saved'
import { waitUntil } from '@vercel/functions';
import { NextResponse } from 'next/server';
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture';
import { canTransition, requiredPermissionForTransition, snapshotUnitCost, computeVariance, type TransferStatus, type CostMethod } from '@/lib/pos/transfer-engine';
import { z } from 'zod';
import { validateBody, zId } from '@/lib/api/validate';

// M21 — a transfer status move plus optional per-line quantities. The handler keeps its own
// transition check and messages; line rows are read by the handler, never refused here.
const TransitionBody = z.object({
  to_status: z.string().nullish(),
  item_updates: z.array(z.unknown()).nullish(),
  cancellation_reason: z.string().nullish(),
  pos_user_id: zId.nullish(),
}).passthrough();

type Params = { params: Promise<{ id: string }> }

async function _POST(req: Request, { params }: Params, { supabase, userId, businessId: bid }: BusinessContext) {
  const { id } = await params;

  const parsed = await validateBody(req, TransitionBody);
  if ('error' in parsed) return parsed.error;
  const { to_status: toStatusRaw, item_updates: itemUpdatesRaw, cancellation_reason, pos_user_id } = parsed.data;
  const to_status = toStatusRaw as TransferStatus;
  const item_updates = itemUpdatesRaw as Array<{ id: string; quantity_approved?: number; quantity_sent?: number; quantity_received?: number; variance_reason?: string; variance_note?: string }> | null | undefined;

  const { data: transfer } = await supabase.from('pos_inventory_transfers').select('*').eq('id', id).eq('business_id', bid).maybeSingle();
  if (!transfer) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const from = transfer.status as TransferStatus;
  if (!canTransition(from, to_status)) {
    return NextResponse.json({ error: `Cannot transition ${from} → ${to_status}` }, { status: 400 });
  }

  const requiredFlag = requiredPermissionForTransition(from, to_status);
  if (requiredFlag && pos_user_id) {
    const { data: posUser } = await supabase.from('pos_users').select('permissions').eq('id', pos_user_id).maybeSingle();
    const perms = (posUser?.permissions as Record<string, unknown>) ?? {};
    if (perms[requiredFlag] !== true) {
      return NextResponse.json({ error: `Missing permission: ${requiredFlag}` }, { status: 403 });
    }
  }

  const now = new Date().toISOString();
  const updates: Record<string, unknown> = { status: to_status };

  if (to_status === 'approved')    { updates.approved_by = userId;    updates.approved_at = now; }
  if (to_status === 'in_transit')  { updates.shipped_by = userId;     updates.shipped_at = now; }
  if (to_status === 'received')    { updates.received_by = userId;    updates.received_at = now; }
  if (to_status === 'reconciled')  { updates.reconciled_by = userId;  updates.reconciled_at = now; updates.completed_at = now; }
  if (to_status === 'cancelled')   { updates.cancellation_reason = cancellation_reason ?? null; updates.completed_at = now; }

  if (item_updates?.length) {
    for (const u of item_updates) {
      const patch: Record<string, unknown> = {};
      if (u.quantity_approved !== undefined) patch.quantity_approved = Number(u.quantity_approved) || 0;
      if (u.quantity_sent !== undefined)     patch.quantity_sent = Number(u.quantity_sent) || 0;
      if (u.quantity_received !== undefined) patch.quantity_received = Number(u.quantity_received) || 0;
      if (u.variance_reason !== undefined)   patch.variance_reason = u.variance_reason || null;
      if (u.variance_note !== undefined)     patch.variance_note = u.variance_note || null;
      if (Object.keys(patch).length) {
        noted(await supabase.from('pos_inventory_transfer_items').update(patch).eq('id', u.id).eq('transfer_id', id), 'pos_inventory_transfer_items update');
      }
    }
  }

  // ── Deduct source stock on 'in_transit' (shipped) ──
  if (to_status === 'in_transit') {
    const { data: items } = await supabase.from('pos_inventory_transfer_items').select('*').eq('transfer_id', id);
    let totalCost = 0;
    for (const item of items ?? []) {
      // BUGFIX-POS-4 FIX 4 — an explicit quantity_sent of 0 is falsy, so `|| quantity_approved` wrongly shipped
      // the approved qty instead of 0. Use quantity_sent when present (including 0), else quantity_approved.
      const qty = item.quantity_sent != null ? Number(item.quantity_sent) : Number(item.quantity_approved ?? 0);
      if (qty <= 0) continue;
      const { data: inv } = await supabase.from('pos_outlet_inventory')
        .select('outlet_id, product_id, items_on_hand, item_cost, last_item_cost, last_received_at')
        .eq('outlet_id', transfer.from_outlet_id).eq('product_id', item.product_id).maybeSingle();
      const unitCost = snapshotUnitCost(inv ?? null, (transfer.cost_method as CostMethod) ?? 'fifo');
      const lineCost = qty * unitCost;
      totalCost += lineCost;
      const { error: tiErr } = await supabase.from('pos_inventory_transfer_items').update({
        unit_cost: unitCost, line_cost: lineCost, quantity_sent: qty,
      }).eq('id', item.id);
      if (tiErr) console.error('[pos/transfers/transition] transfer-item update failed:', tiErr.message); // BUGFIX-POS-4 FIX 5
      if (inv) {
        const { error: srcErr } = await supabase.from('pos_outlet_inventory').update({
          items_on_hand: Math.max(0, (Number(inv.items_on_hand) || 0) - qty),
          updated_at: now,
        }).eq('outlet_id', transfer.from_outlet_id).eq('product_id', item.product_id);
        if (srcErr) console.error('[pos/transfers/transition] source stock deduct failed:', srcErr.message); // BUGFIX-POS-4 FIX 5
      }
    }
    updates.total_cost = +totalCost.toFixed(2);
  }

  // ── Add destination stock on 'received' ──
  if (to_status === 'received') {
    const { data: items } = await supabase.from('pos_inventory_transfer_items').select('*').eq('transfer_id', id);
    for (const item of items ?? []) {
      const qtyReceived = Number(item.quantity_received) || 0;
      if (qtyReceived <= 0) continue;
      const { data: destInv } = await supabase.from('pos_outlet_inventory')
        .select('items_on_hand').eq('outlet_id', transfer.to_outlet_id).eq('product_id', item.product_id).maybeSingle();
      if (destInv) {
        const { error: dstErr } = await supabase.from('pos_outlet_inventory').update({
          items_on_hand: (Number(destInv.items_on_hand) || 0) + qtyReceived,
          last_item_cost: Number(item.unit_cost) || 0,
          last_received_at: now, updated_at: now,
        }).eq('outlet_id', transfer.to_outlet_id).eq('product_id', item.product_id);
        if (dstErr) console.error('[pos/transfers/transition] dest stock add failed:', dstErr.message); // BUGFIX-POS-4 FIX 5
      } else {
        const { error: dstInsErr } = await supabase.from('pos_outlet_inventory').insert({
          business_id: bid, outlet_id: transfer.to_outlet_id, product_id: item.product_id,
          items_on_hand: qtyReceived, last_item_cost: Number(item.unit_cost) || 0,
          last_received_at: now,
        });
        if (dstInsErr) console.error('[pos/transfers/transition] dest stock insert failed:', dstInsErr.message); // BUGFIX-POS-4 FIX 5
      }
    }
  }

  // ── Variance on 'reconciled' ──
  if (to_status === 'reconciled') {
    const { data: items } = await supabase.from('pos_inventory_transfer_items').select('*').eq('transfer_id', id);
    const variance = computeVariance((items ?? []).map(i => ({
      product_id: i.product_id,
      quantity_requested: Number(i.quantity_requested) || 0,
      quantity_approved: Number(i.quantity_approved) || 0,
      quantity_sent: Number(i.quantity_sent) || 0,
      quantity_received: Number(i.quantity_received) || 0,
      unit_cost: Number(i.unit_cost) || 0,
    })));
    updates.total_variance_units = variance.total_variance_units;
    updates.total_variance_cost = variance.total_variance_cost;
    for (const line of variance.lines) {
      noted(await supabase.from('pos_inventory_transfer_items').update({
        variance_units: line.variance_units,
      }).eq('transfer_id', id).eq('product_id', line.product_id), 'pos_inventory_transfer_items update');
    }
  }

  noted(await supabase.from('pos_inventory_transfers').update(updates).eq('id', id).eq('business_id', bid), 'pos_inventory_transfers update');

  const eventTypeMap: Partial<Record<TransferStatus, string>> = {
    requested: 'requested', approved: 'approved', in_transit: 'shipped',
    received: 'received', reconciled: 'reconciled', cancelled: 'cancelled',
  };
  noted(await supabase.from('pos_transfer_events').insert({
    transfer_id: id, business_id: bid,
    event_type: eventTypeMap[to_status] ?? 'created',
    from_status: from, to_status,
    actor_user_id: userId, actor_pos_user_id: pos_user_id ?? null,
    metadata: { cancellation_reason: cancellation_reason ?? null },
  }), 'pos_transfer_events insert');

  // Fire ariaObserve for negative variance on reconciled
  if (to_status === 'reconciled' && Number(updates.total_variance_units) < 0) {
    // FIX-SWEEP-A P9 — the observation awaits a model call (ariaInsight) and createDecision; it no
    // longer holds the response. Same observation, after the response, via waitUntil (the
    // create-sale.ts / cart-line-actions pattern).
    waitUntil((async () => { try {
      const { ariaObserve } = await import('@/lib/aria/brain');
      await ariaObserve({
        business_id: bid,
        category: 'inventory',
        event_type: 'transfer_variance_detected',
        data: {
          transfer_id: id,
          transfer_number: transfer.transfer_number,
          total_variance_units: updates.total_variance_units,
          total_variance_cost: updates.total_variance_cost,
          from_outlet_id: transfer.from_outlet_id,
          to_outlet_id: transfer.to_outlet_id,
        },
        triggered_by: 'transfers/transition',
      });
    } catch (e) { console.error('[non-fatal]', e) } })())
  }

  return NextResponse.json({ ok: true, status: to_status });
}

export const POST = withBusinessContext('pos/transfers/[id]/transition', _POST);
