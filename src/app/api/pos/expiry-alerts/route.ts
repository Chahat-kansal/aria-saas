export const dynamic = 'force-dynamic'
import { costWords } from '@/lib/pricing/cost-words'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { resolveCostFor } from '@/lib/inventory/resolve-cost'
import { adjustOutletStock, resolveOutletId } from '@/lib/inventory/outlet-stock'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access'
import { z } from 'zod'
import { validateBody, zId, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — acknowledging one expiry alert. The handler keeps its own messages.
const ExpiryAlertPatchBody = z.object({
  id: zId.nullish(),
  acknowledged: z.unknown(),
}).passthrough()

// M21 — acting on an expiring product: mark down, write off, or log waste. The handler keeps its own messages.
const ExpiryAlertPostBody = z.object({
  action: z.string().nullish(),
  product_id: zId.nullish(),
  alert_id: zId.nullish(),
  business_id: zId.nullish(),
  markdown_pct: zNumeric.nullish(),
  write_off_qty: zNumeric.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const bid = searchParams.get('business_id') ?? await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ alerts: [] })
  const denied = await verifyBusinessAccess(user.id, bid)
  if (denied) return denied

  const { data: alerts, error } = await supabase
    .from('pos_expiry_alerts')
    .select('*, pos_products(name, price), pos_product_batches(expiry_date)')
    .eq('business_id', bid)
    .eq('acknowledged', false)
    .order('days_until_expiry', { ascending: true })
    .limit(20)
  if (error) return NextResponse.json({ error: 'The expiry warnings could not be read.', alerts: [] }, { status: 500 })

  // The button takes 30% off. What that sets, and whether it is below cost, is said before it is pressed.
  const costs = await resolveCostBatch(supabase, bid, null, [...new Set((alerts ?? []).map(a => String(a.product_id)))])
  const down = (a: any) => +(Number(a.pos_products?.price ?? 0) * 0.7).toFixed(2)
  return NextResponse.json({
    alerts: (alerts ?? []).map((a: any) => ({
      ...a,
      markdown_to: down(a) > 0 ? down(a) : null,
      cost_words: costWords(down(a), costs.get(String(a.product_id))),
      expiry_date: a.pos_product_batches?.expiry_date ?? null, // the date is on the batch, not on the warning
      product_name: a.pos_products?.name ?? 'Unknown product',
    })),
  })
}

// CANON-SEC-1 — no business-scoping existed on this update at all (id alone). pos_expiry_alerts
// carries an RLS ALL policy scoped to business ownership (biz_expiry_alerts), so on the
// RLS-scoped client a foreign id already matched zero rows — defense-in-depth-only. Explicit
// scoping added anyway; moving onto withBusinessContext is the fix and canonicalization in one act.
async function _PATCH(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ExpiryAlertPatchBody)
  if ('error' in parsed) return parsed.error
  const { id, acknowledged } = parsed.data
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const { error } = await supabase.from('pos_expiry_alerts')
    .update({ acknowledged: acknowledged ?? true }).eq('id', id).eq('business_id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

// CANON-SEC-1 — the genuinely-exploitable gap: product_id was gated by an RLS-scoped SELECT
// (safe, since pos_products carries a WITH CHECK'd business-scoped RLS policy), but the actual
// writes ran via supabaseAdmin (no RLS backstop) scoped by id alone — and alert_id specifically
// was NEVER checked against product_id or business ownership at all before its supabaseAdmin
// update. A caller could supply their OWN valid product_id (passes the RLS gate) alongside a
// FOREIGN business's alert_id and silently acknowledge/dismiss that foreign alert. Every id used
// in every write below (product_id AND alert_id) is now explicitly scoped by the caller's own
// resolved+verified business_id.
async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ExpiryAlertPostBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { action, product_id, alert_id, markdown_pct, write_off_qty } = body
  if (!action || !product_id) return NextResponse.json({ error: 'action and product_id required' }, { status: 400 })

  // Verify ownership via RLS (use user's supabase client), now also explicitly scoped by business_id
  const { data: prod, error: prodErr } = await supabase.from('pos_products').select('id, price, stock_quantity, name').eq('id', product_id).eq('business_id', bid).maybeSingle()
  if (prodErr) return NextResponse.json({ error: 'Could not read the product: ' + prodErr.message }, { status: 500 })
  if (!prod) return NextResponse.json({ error: 'Product not found' }, { status: 404 })

  // BROKEN-WRITES-1 (B22) — pos_waste_log needs business_id, product_name and quantity. The insert named two
  // columns that do not exist, so stock went down and no waste was ever recorded.
  const logWaste = async (quantity: number, reason: string): Promise<string | null> => {
    const { cost } = await resolveCostFor(supabase, bid, String(product_id), null)
    const { error } = await supabaseAdmin.from('pos_waste_log').insert({
      business_id: bid, product_id, product_name: prod.name ?? 'Item', quantity, reason,
      cost_cents: cost != null && cost > 0 ? Math.round(cost * quantity * 100) : null, // no cost on file = unknown, not free
      recorded_at: new Date().toISOString(),
    })
    if (error) console.error('[expiry-alerts] waste not recorded:', error.message)
    return error?.message ?? null
  }

  if (action === 'mark_down') {
    const pct = Math.min(Math.max(Number(markdown_pct ?? 20), 1), 99)
    const newPrice = +(Number(prod.price ?? 0) * (1 - pct / 100)).toFixed(2)
    const { error: priceErr } = await supabaseAdmin.from('pos_products').update({ price: newPrice, updated_at: new Date().toISOString() }).eq('id', product_id).eq('business_id', bid)
    if (priceErr) return NextResponse.json({ error: priceErr.message }, { status: 500 })
    if (alert_id) await supabaseAdmin.from('pos_expiry_alerts').update({ acknowledged: true }).eq('id', alert_id).eq('business_id', bid)
    return NextResponse.json({ ok: true, new_price: newPrice })
  }

  if (action === 'write_off') {
    const qty = Math.min(Number(write_off_qty ?? prod.stock_quantity ?? 0), Number(prod.stock_quantity ?? 0))
    const newQty = Math.max(0, Number(prod.stock_quantity ?? 0) - qty)
    // Waste first: if it cannot be recorded, the stock is left alone and the owner can try again.
    const wasteErr = await logWaste(qty, 'Expired — write off')
    if (wasteErr) return NextResponse.json({ error: 'Nothing was written off: ' + wasteErr }, { status: 500 })
    const { error: stockErr } = await supabaseAdmin.from('pos_products').update({ stock_quantity: newQty, updated_at: new Date().toISOString() }).eq('id', product_id).eq('business_id', bid)
    if (stockErr) return NextResponse.json({ error: 'The waste was recorded, but the stock count was not changed: ' + stockErr.message }, { status: 500 })
    // STOCK-PROOF — the outlet's count is the one the till, the reorder list and the counts use. Only the old product total went down.
    if (qty > 0) {
      const outletId = await resolveOutletId(supabaseAdmin, bid)
      if (outletId && await adjustOutletStock(supabaseAdmin, { businessId: bid, outletId, productId: String(product_id), delta: -qty }) === null) return NextResponse.json({ error: 'The waste was recorded, but the outlet\'s stock count was not changed. Please correct it in Stock.' }, { status: 500 })
    }
    if (alert_id) await supabaseAdmin.from('pos_expiry_alerts').update({ acknowledged: true }).eq('id', alert_id).eq('business_id', bid)
    return NextResponse.json({ ok: true, new_qty: newQty })
  }

  if (action === 'log_waste') {
    const wasteErr = await logWaste(Number(write_off_qty ?? 0), 'Expiry waste log')
    if (wasteErr) return NextResponse.json({ error: 'The waste was not recorded: ' + wasteErr }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}

export const GET   = withErrorCapture('pos/expiry-alerts', _GET)
export const PATCH = withBusinessContext('pos/expiry-alerts', _PATCH)
export const POST  = withBusinessContext('pos/expiry-alerts', _POST)