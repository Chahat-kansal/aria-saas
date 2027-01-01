export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { beforeChange, keepUndo } from '@/lib/undo/store'
import { getBid } from '@/lib/auth/get-bid'
import { PROMO_FIELDS, promoScope } from '@/lib/pos/promo-fields'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ promotions: [] });
  try {
    const { data, error } = await supabase
      .from('pos_promotions')
      .select('*')
      .eq('business_id', bid)
      .order('created_at', { ascending: false });
    if (error) {
      // Table may not exist yet — return empty gracefully
      if (error.code === '42P01') return NextResponse.json({ promotions: [], table_missing: true });
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ promotions: data ?? [] });
  } catch {
    return NextResponse.json({ promotions: [] });
  }
}

const PROMO_TYPE_MAP: Record<string, string> = {
  percent: 'percent_off',
  percentage_discount: 'percent_off',
  fixed: 'amount_off',
  fixed_discount: 'amount_off',
  multibuy: 'bogo',
}

// PROMO-FORM-PARITY-1 — allowlist moved to '@/lib/pos/promo-fields' so it can be unit-tested.


function normPromoPayload(body: Record<string, unknown>, bid?: string): Record<string, unknown> {
  const rawType = String(body.promotion_type ?? body.discount_type ?? body.type ?? 'percent_off')
  // TILL-EIGHT-1 — "Buy 3 @ 10% off" was turned into buy-one-get-one, which gave a whole item away.
  const promotion_type = rawType === 'multibuy' && body.discount_percent != null ? 'multibuy' : PROMO_TYPE_MAP[rawType] ?? rawType
  const p: Record<string, unknown> = { ...body, promotion_type }
  // cleanup legacy keys
  delete p.type; delete p.discount_type; delete p.is_active
  if (body.is_active !== undefined && p.active === undefined) p.active = body.is_active
  // field aliases
  if (body.stackable !== undefined) { if (p.stacks_with_others === undefined) p.stacks_with_others = body.stackable; delete p.stackable }
  if (body.max_uses !== undefined) { if (p.max_total_uses === undefined) p.max_total_uses = body.max_uses; delete p.max_uses }
  if (body.uses_count !== undefined) { if (p.current_uses === undefined) p.current_uses = body.uses_count; delete p.uses_count }
  if (body.start_at !== undefined) { if (p.starts_at === undefined) p.starts_at = body.start_at; delete p.start_at }
  if (body.end_at !== undefined) { if (p.ends_at === undefined) p.ends_at = body.end_at; delete p.end_at }
  // unpack conditions object { min_spend, min_qty, customer_segment }
  if (body.conditions && typeof body.conditions === 'object') {
    const c = body.conditions as Record<string, unknown>
    if (c.min_spend != null && p.min_spend === undefined) p.min_spend = c.min_spend
    if (c.min_qty != null && p.buy_quantity === undefined) p.buy_quantity = c.min_qty
    if (c.customer_segment != null && p.customer_group_id === undefined) p.customer_group_id = c.customer_segment
    delete p.conditions
  }
  // SECURITY: allowlist to pos_promotions' real columns only — everything built above still
  // originates from a {...body} spread, so unrecognized/malicious keys must be dropped here,
  // right before the value is handed to the DB write.
  const out: Record<string, unknown> = {}
  for (const f of PROMO_FIELDS) if (f in p) out[f] = p[f]
  if (bid) out.business_id = bid
  return out
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });
  try {
    const body = await req.json();
    const scope = promoScope(body as Record<string, unknown>)
    if (scope.error) return NextResponse.json({ error: scope.error }, { status: 400 })
    const payload = normPromoPayload(scope.applies_to ? { ...(body as Record<string, unknown>), applies_to: scope.applies_to } : body as Record<string, unknown>, bid)
    const { data, error } = await supabase.from('pos_promotions').insert(payload).select().single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const before = { table: 'pos_promotions' as const, keys: [data.id as string], rows: [] }
    return NextResponse.json({ promotion: data, ...(await keepUndo({ businessId: bid, userId: user.id, what: 'promotion_changed', before: [before] })) });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  try {
    const raw = await req.json();
    const body = normPromoPayload(raw as Record<string, unknown>)
    delete body.business_id
    // M90 — pausing a promotion sends only { active }. The kind was then filled in as "percent off", so a two-for-one came back from a pause as something else.
    if (!('promotion_type' in raw) && !('discount_type' in raw) && !('type' in raw)) delete body.promotion_type
    const before = await beforeChange('pos_promotions', bid, [id])
    const { error } = await supabase.from('pos_promotions').update(body).eq('id', id).eq('business_id', bid);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, ...(await keepUndo({ businessId: bid, userId: user.id, what: 'promotion_changed', before: [before] })) });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  // A promotion customers have used is not offered back: deleting it can take the record of those uses with it.
  const used = await supabase.from('pos_promotion_redemptions').select('id').eq('promotion_id', id).eq('business_id', bid).limit(1)
  const before = used.error || used.data?.length ? null : await beforeChange('pos_promotions', bid, [id])
  const { error } = await supabase.from('pos_promotions').delete().eq('id', id).eq('business_id', bid);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, ...(await keepUndo({ businessId: bid, userId: user.id, what: 'promotion_changed', before: [before] })) });
}

export const GET = withErrorCapture('pos/promotions', _GET)
export const POST = withErrorCapture('pos/promotions', _POST)
export const PATCH = withErrorCapture('pos/promotions', _PATCH)
export const DELETE = withErrorCapture('pos/promotions', _DELETE)
