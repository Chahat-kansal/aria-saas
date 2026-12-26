export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { noted } from '@/lib/db/saved'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { applyMobileCount, applyMobileReceive, mobileLines, mobileMessage } from '@/lib/inventory/mobile-apply'

// M21 — submitting a mobile scan session; only optional notes are read.
const MobileSubmitBody = z.object({
  notes: z.string().nullish(),
}).passthrough()

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, MobileSubmitBody)
  if ('error' in parsed) return parsed.error
  const { notes } = parsed.data;

  const { data: session } = await supabase.from('mobile_inventory_sessions')
    .select('*').eq('id', params.id).maybeSingle();
  if (!session) return NextResponse.json({ error: 'Session not found' }, { status: 404 });

  // SECURITY-CRITICAL-3 — bid used to be a client-supplied business_id that could override the
  // session's real owner, checked only against "attacker owns *some* business," never that it
  // matched session.business_id. bid is now always the session's own, authoritative value — the
  // ownership check below correctly rejects whenever the session belongs to a different business,
  // regardless of anything the client sends.
  const bid = session.business_id;
  const { data: biz } = await supabase.from('businesses').select('id')
    .eq('id', bid).eq('user_id', user.id).maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const items = (Array.isArray(session.scanned_items) ? session.scanned_items : []) as any[];

  // One submit wins: a double tap must not add a delivery twice.
  const { data: mine, error: claimErr } = await supabase.from('mobile_inventory_sessions').update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('id', params.id).eq('business_id', bid).eq('status', 'active').select('id');
  if (claimErr) return NextResponse.json({ error: claimErr.message }, { status: 500 });
  if (!mine?.length) return NextResponse.json({ error: 'This was already submitted.' }, { status: 409 });

  let message: string | null = null;
  if (session.session_type === 'count' || session.session_type === 'receive') {
    const { lines, unknown } = mobileLines(items, session.session_type);
    const result = session.session_type === 'count'
      ? await applyMobileCount(supabase, bid, user.id, lines)
      : await applyMobileReceive(supabase, bid, user.email ?? 'Owner', lines);
    if (!result || (lines.length > 0 && result.failed.length === lines.length)) {
      const { error: backErr } = await supabase.from('mobile_inventory_sessions').update({ status: 'active', completed_at: null }).eq('id', params.id).eq('business_id', bid);
      if (backErr) console.error('[mobile-submit] session not reopened:', backErr.message);
      return NextResponse.json({ error: 'Nothing was saved. Please try again.' }, { status: 500 });
    }
    message = mobileMessage(session.session_type, result, unknown);
  }

  if (session.session_type === 'order') {
    // Create a manual purchase order draft
    const totalCostCents = items.reduce((s: number, i: any) =>
      s + ((i.scanned_qty || 0) * (i.unit_cost_cents || 0)), 0);
    const orderItems = items.map((i: any) => ({
      product_id: i.product_id,
      product_name: i.product_name,
      barcode: i.barcode,
      sku: i.sku,
      current_stock: i.current_stock,
      suggested_qty: i.scanned_qty,
      manual_qty: null,
      unit_cost_cents: i.unit_cost_cents || 0,
      total_cost_cents: (i.scanned_qty || 0) * (i.unit_cost_cents || 0),
      reason: 'Scanned via mobile order builder',
    }));

    noted(await supabase.from('purchase_order_drafts').insert({
      business_id: bid,
      draft_type: 'manual',
      status: 'draft',
      items: orderItems,
      total_cost_cents: totalCostCents,
      notes: notes || `Mobile scan order — ${new Date().toLocaleString('en-AU')}`,
      week_starting: new Date().toISOString().split('T')[0],
    }), 'purchase_order_drafts insert');
  }

  // Mark session as completed. bid is now always session.business_id (see above), but the
  // explicit filter here is defense-in-depth against a future refactor reintroducing a
  // client-controlled override on this specific write.
  noted(await supabase.from('mobile_inventory_sessions').update({
    status: 'completed',
    completed_at: new Date().toISOString(),
    submitted_by: user.email,
    notes: notes || session.notes,
  }).eq('id', params.id).eq('business_id', bid), 'mobile_inventory_sessions update');

  return NextResponse.json({ ok: true, type: session.session_type, items_processed: items.length, message });
}

export const POST = withErrorCapture('pos/mobile-session/[id]/submit', _POST)
