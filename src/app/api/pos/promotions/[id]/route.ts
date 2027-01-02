export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { beforeChange, keepUndo } from '@/lib/undo/store'
import { validateBody, zFlag } from '@/lib/api/validate'

// LIVE-REPAIR-5 A4 — PATCH spread the whole body, so a request could rewrite id, business_id or
// created_at. Writable = live pos_promotions columns (18 Dec 2026) minus id, business_id,
// created_at and updated_at (set below).
const PROMOTION_WRITABLE = [
  'name', 'type', 'value', 'min_quantity', 'applies_to', 'category_id', 'product_id', 'valid_from',
  'valid_until', 'is_active', 'active', 'promotion_type', 'product_ids', 'category_ids',
  'buy_quantity', 'get_quantity', 'discount_amount', 'discount_percent', 'bundle_price', 'min_spend',
  'starts_at', 'ends_at', 'notes', 'discount_type', 'active_days', 'active_hour_start',
  'active_hour_end', 'requires_code', 'max_uses_per_day', 'max_uses_per_customer',
  'stacks_with_others', 'stack_priority', 'customer_group_id', 'min_customer_lifetime_spend',
  'min_customer_visits', 'max_total_uses', 'current_uses', 'exclude_discounted', 'idempotency_key',
  'trigger_type', 'trigger_config',
] as const
const PromotionPatchBody = z.object({
  active: zFlag.nullish(),
  is_active: zFlag.nullish(),
}).passthrough()

type Params = { params: Promise<{ id: string }> | { id: string } }

async function _PATCH(req: Request, { params }: Params, { supabase, userId, businessId: bid }: BusinessContext) {
  const { id } = 'then' in params ? await params : params
  const parsed = await validateBody(req, PromotionPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data as Record<string, unknown>
  const picked: Record<string, unknown> = {}
  for (const k of PROMOTION_WRITABLE) if (k in body) picked[k] = body[k]
  const payload: Record<string, unknown> = { ...picked, updated_at: new Date().toISOString() }
  // Normalize: DB uses 'active' not 'is_active'
  if (body.is_active !== undefined && payload.active === undefined) payload.active = body.is_active
  delete payload.is_active

  const before = await beforeChange('pos_promotions', bid, [id])
  const { error } = await supabase.from('pos_promotions').update(payload).eq('id', id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, ...(await keepUndo({ businessId: bid, userId, what: 'promotion_changed', before: [before] })) })
}

export const PATCH = withBusinessContext('pos/promotions/[id]', _PATCH)

async function _DELETE(_req: Request, { params }: Params, { supabase, userId, businessId: bid }: BusinessContext) {
  const { id } = 'then' in params ? await params : params
  // A promotion customers have used is not offered back: deleting it can take the record of those uses with it.
  const used = await supabase.from('pos_promotion_redemptions').select('id').eq('promotion_id', id).eq('business_id', bid).limit(1)
  const before = used.error || used.data?.length ? null : await beforeChange('pos_promotions', bid, [id])
  const { error } = await supabase.from('pos_promotions').delete().eq('id', id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, ...(await keepUndo({ businessId: bid, userId, what: 'promotion_changed', before: [before] })) })
}

export const DELETE = withBusinessContext('pos/promotions/[id]', _DELETE)