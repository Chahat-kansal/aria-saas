export const dynamic = 'force-dynamic'
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ outlet_id: z.string().optional() }).passthrough()

// M21 — a stock adjustment at one outlet. adjustment is added straight to items_on_hand, so it
// must be a real number (a string would concatenate). The handler keeps its own 'required' message.
const InventoryAdjustBody = z.object({
  product_id: zId.nullish(),
  outlet_id: zId.nullish(),
  adjustment: z.number().optional(),
  reason: z.string().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ ok: true, data: [] })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const outletId = searchParams.get('outlet_id')

  let q = supabase
    .from('pos_outlet_inventory')
    .select('*, pos_products!inner(name, sku, price, low_stock_threshold)')
    .eq('business_id', bid)

  if (outletId) q = q.eq('outlet_id', outletId)

  const { data, error } = await allRows(q.order('items_on_hand', { ascending: true }).order('id'))
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, data: data ?? [] })
}

async function _PATCH(req: Request, _context: unknown, { supabase, userId, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, InventoryAdjustBody)
  if ('error' in parsed) return parsed.error
  const { product_id, outlet_id, adjustment, reason } = parsed.data
  if (!product_id || !outlet_id || adjustment === undefined) {
    return NextResponse.json({ error: 'product_id, outlet_id, adjustment required' }, { status: 400 })
  }

  const { data: current, error: readErr } = await supabase
    .from('pos_outlet_inventory')
    .select('items_on_hand')
    .eq('business_id', bid)
    .eq('product_id', product_id)
    .eq('outlet_id', outlet_id)
    .maybeSingle()
  // LIVE-REPAIR-5 C1 — a failed read must not be treated as "0 on hand": that would overwrite the
  // real count with the bare adjustment.
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })

  const newQty = (current?.items_on_hand ?? 0) + adjustment

  const { data, error } = await supabase
    .from('pos_outlet_inventory')
    .upsert({
      business_id: bid, product_id, outlet_id,
      items_on_hand: newQty,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'business_id,product_id,outlet_id' })
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Log the adjustment. LIVE-REPAIR-5 C1 — the insert RETURNS its error (the try never saw it);
  // check it. The stock has already moved, so a failed audit row is logged, not a 500 (a 500 here
  // would invite a retry that applies the adjustment twice) — same as pos/stock/adjust.
  try {
    const { error: adjErr } = await supabase.from('pos_stock_adjustments').insert({
      business_id: bid, product_id, outlet_id,
      adjustment_qty: adjustment,
      reason: reason ?? null,
      adjusted_by: userId,
      created_at: new Date().toISOString(),
    })
    if (adjErr) console.error('[pos/inventory] adjustment audit insert failed:', adjErr.message)
  } catch (e) { console.error('[non-fatal]', e) }

  return NextResponse.json({ ok: true, data })
}

export const GET   = withErrorCapture('pos/inventory', _GET)
export const PATCH = withBusinessContext('pos/inventory', _PATCH)