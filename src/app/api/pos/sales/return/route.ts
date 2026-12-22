export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { logSaleEdit } from '@/lib/pos/sale-audit';
import { enforceRefundLimit } from '@/lib/pos/refund-limits';
import { tillStaffId } from '@/lib/pos/check-permission';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { processReturn } from '@/lib/pos/return-engine'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 });

  const { sale_id, items, reason, manager_token, pos_user_id, idempotency_key } = await req.json();
  if (!sale_id || !items?.length) return NextResponse.json({ error: 'sale_id and items required' }, { status: 400 });

  const { data: orig } = await supabase.from('pos_sales').select('*').eq('id', sale_id).eq('business_id', bid).maybeSingle();
  if (!orig) return NextResponse.json({ error: 'Sale not found' }, { status: 404 });

  // SECURITY-CRITICAL-1 — sale_id above is already verified to belong to bid; scoping this query by
  // that SAME sale_id (not just the client-supplied item ids) is what stops a caller from supplying
  // another tenant's sale_item_id and having it accepted as if it belonged to their own verified sale.
  // Without this, claim_return_qty (business-id-blind, id-only) would mutate a foreign tenant's real
  // sale-item row and this route would fabricate a refund from it (BUG-HUNT-1 Tier 0.2).
  const itemIds = items.map((i: { sale_item_id: string }) => i.sale_item_id);
  const { data: origItems } = await supabase.from('pos_sale_items').select('*').eq('sale_id', sale_id).in('id', itemIds);
  if (!origItems?.length) return NextResponse.json({ error: 'Items not found' }, { status: 404 });

  // POS-1 — one refund engine. This route kept its own copy, which gave back the shelf price of a
  // discounted item, never raised the count the till reads, and did not tell the register about the cash.
  type Orig = (typeof origItems)[number];
  const lines = (origItems as Orig[]).flatMap(oi => {
    const reqItem = items.find((i: { sale_item_id: string; qty?: number }) => i.sale_item_id === oi.id);
    const left = (Number(oi.quantity) || 0) - (Number(oi.returned_quantity) || 0);
    const quantity = Math.floor(Number(reqItem?.qty ?? left) || 0);
    return quantity > 0 ? [{ original_item_id: oi.id as string, product_id: oi.product_id as string | null, product_name: String(oi.product_name ?? 'Item'), quantity, unit_price: Number(oi.unit_price) || 0, condition: 'good' as const, restock: true }] : [];
  });
  if (lines.length === 0) return NextResponse.json({ error: 'No returnable items' }, { status: 400 });
  let limitApprovedBy: string | null = null;
  const outcome = await processReturn(supabase, {
    business_id: bid, original_sale_id: sale_id, performed_by_user_id: user.id,
    pos_user_id: await tillStaffId(supabase, bid, pos_user_id), manager_approved_by: null,
    reason_code: 'other', reason_note: typeof reason === 'string' ? reason : null,
    refund_method: 'original_payment', lines, customer_id: orig.customer_id ?? null,
    idempotency_key: typeof idempotency_key === 'string' ? idempotency_key : null,
    approve: async amount => {
      const gate = await enforceRefundLimit(supabase, { businessId: bid, amount, managerToken: manager_token ?? null });
      if (gate.ok) limitApprovedBy = gate.approvedBy;
      return gate;
    },
  });
  if (!outcome.ok) return outcome.response ?? NextResponse.json({ error: outcome.error }, { status: outcome.status ?? 409 });
  const refundTotal = -outcome.result.total_refund;
  const refundItems = lines.map(l => ({ product_id: l.product_id, quantity: -l.quantity }));
  const { data: refundSale, error: refundReadErr } = await supabase.from('pos_sales').select('*').eq('id', String(outcome.result.return_sale_id)).maybeSingle();
  if (refundReadErr || !refundSale) return NextResponse.json({ refund_sale: { id: outcome.result.return_sale_id }, total: refundTotal });

  await logSaleEdit(supabase, {
    sale_id,
    business_id: bid,
    edited_by: user.id,
    action: 'return',
    new_value: {
      return_sale_id: refundSale.id,
      ...(limitApprovedBy ? { manager_approved_by: limitApprovedBy } : {}),
      items: refundItems.map(i => ({ product_id: i.product_id, qty: i.quantity })),
    },
    reason,
  });

  // The engine writes the pos_audit_log row (staff, manager, amount).
  return NextResponse.json({ refund_sale: refundSale, total: refundTotal, tenders: outcome.result.tenders ?? {}, warnings: outcome.result.warnings ?? [] });
}

export const POST = withErrorCapture('pos/sales/return', _POST)
