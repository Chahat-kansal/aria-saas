export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { allRowsFor, allRows } from '@/lib/pos/read-all'
import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getActingStaff } from '@/lib/inventory/staff-session'
import { logWaste } from '@/lib/inventory/waste'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric } from '@/lib/api/validate'

// M21 B6 — called by the installed inventory staff app, whose offline queue (enqueueSafe) can replay
// an older payload after a deploy: every field optional and wide, unknown keys kept, line lists only
// checked to be lists. The handler keeps its own 400 messages.
const ExpiringBody = z.object({
  batch_id: zId.nullish(), alert_id: zId.nullish(), action: z.string().nullish(), qty: zNumeric.nullish(),
}).passthrough()

// INV-SUPPLY-TILES — Expiring stock. Reads pos_product_batches (expiry_tracked, qty remaining) and buckets by
// days-to-expiry. Two attributed actions: WASTE (atomically zero the batch then run the canonical waste path —
// decrement items_on_hand + pos_waste_log + attributed adjustment) or MARKDOWN (file a pos_expiry_alerts flag;
// NO price/stock change — markdown pricing is an owner decision, this just surfaces it). No new stock primitive.

type Params = { params: Promise<{ slug: string }> }

function aestToday(): Date {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(new Date())
  return new Date(`${d}T00:00:00+10:00`)
}
function daysLeft(expiry: string): number {
  const e = new Date(`${expiry}T00:00:00+10:00`).getTime()
  return Math.round((e - aestToday().getTime()) / 86400_000)
}
function bucketOf(d: number): 'expired' | 'urgent' | 'soon' | 'ok' {
  if (d < 0) return 'expired'
  if (d <= 3) return 'urgent'
  if (d <= 14) return 'soon'
  return 'ok'
}

async function _GET(req: Request, { params }: Params) {
  const { slug } = await params
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const acting = await getActingStaff(bid)
  if (!acting) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const outletId = new URL(req.url).searchParams.get('outlet_id') || null

  // True FEFO: expiry_date asc, created_at asc as tie-breaker. Scoped to outlet when provided.
  let bq = supabaseAdmin.from('pos_product_batches')
    .select('id, product_id, outlet_id, batch_ref, quantity_remaining, expiry_date, expiry_tracked')
    .eq('business_id', bid).eq('expiry_tracked', true).gt('quantity_remaining', 0)
    .order('expiry_date', { ascending: true }).order('created_at', { ascending: true })
  if (outletId) bq = bq.eq('outlet_id', outletId)
  const { data: batches } = await allRows(bq.order('id'))

  const pIds = [...new Set((batches ?? []).map(b => b.product_id as string).filter(Boolean))]
  const oIds = [...new Set((batches ?? []).map(b => b.outlet_id as string).filter(Boolean))]
  const bIds = (batches ?? []).map(b => b.id as string)
  const [{ data: prods }, { data: outlets }, { data: activeAlerts }] = await Promise.all([
    pIds.length ? allRowsFor(pIds, some => supabaseAdmin.from('pos_products').select('id, name, cost_price').in('id', some).order('id')) : Promise.resolve({ data: [] as Array<{ id: string; name: string; cost_price: number | null }> }),
    oIds.length ? supabaseAdmin.from('pos_outlets').select('id, name').in('id', oIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    bIds.length ? allRowsFor(bIds, some => supabaseAdmin.from('pos_expiry_alerts').select('id, batch_id').in('batch_id', some).eq('acknowledged', false).eq('alert_type', 'markdown').order('id')) : Promise.resolve({ data: [] as Array<{ id: string; batch_id: string }> }),
  ])
  const pName = new Map((prods ?? []).map(p => [p.id as string, p.name as string]))
  const pCost = new Map((prods ?? []).map(p => [p.id as string, p.cost_price != null && Number(p.cost_price) > 0 ? Number(p.cost_price) : null]))
  const oName = new Map((outlets ?? []).map(o => [o.id as string, o.name as string]))
  const alertByBatch = new Map((activeAlerts ?? []).map(a => [a.batch_id as string, a.id as string]))

  const counts = { expired: 0, urgent: 0, soon: 0, ok: 0 }
  const rows = (batches ?? []).map(b => {
    const d = daysLeft(b.expiry_date as string)
    const bucket = bucketOf(d)
    counts[bucket]++
    const qty = Number(b.quantity_remaining) || 0
    const cost = pCost.get(b.product_id as string) ?? null
    return {
      id: b.id, product_id: b.product_id, product_name: pName.get(b.product_id as string) ?? 'Item',
      outlet_id: b.outlet_id, outlet_name: oName.get(b.outlet_id as string) ?? '—',
      batch_ref: b.batch_ref, quantity_remaining: qty,
      expiry_date: b.expiry_date, days_left: d, bucket,
      cost_at_risk: cost != null ? Math.round(qty * cost * 100) / 100 : null,
      alert_id: alertByBatch.get(b.id as string) ?? null,
    }
  })

  return NextResponse.json({ acting: { id: acting.staff_id, name: acting.staff_name }, counts, batches: rows })
}

async function _POST(req: Request, { params }: Params) {
  const { slug } = await params
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const acting = await getActingStaff(bid)
  if (!acting) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, ExpiringBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { batch_id?: string; alert_id?: string; action?: 'waste' | 'markdown' | 'acknowledge_markdown'; qty?: number }
  if (!body.action || !['waste', 'markdown', 'acknowledge_markdown'].includes(body.action)) return NextResponse.json({ error: 'valid action required' }, { status: 400 })

  // ── ACKNOWLEDGE MARKDOWN: dismiss the alert flag (owner has actioned it) ──
  if (body.action === 'acknowledge_markdown') {
    if (!body.alert_id) return NextResponse.json({ error: 'alert_id required' }, { status: 400 })
    const { error } = await supabaseAdmin.from('pos_expiry_alerts')
      .update({ acknowledged: true }).eq('id', body.alert_id).eq('business_id', bid)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, action: 'acknowledge_markdown' })
  }

  if (!body.batch_id) return NextResponse.json({ error: 'batch_id required' }, { status: 400 })

  const { data: batch } = await supabaseAdmin.from('pos_product_batches')
    .select('id, product_id, outlet_id, batch_ref, quantity_remaining, expiry_date').eq('id', body.batch_id).eq('business_id', bid).maybeSingle()
  if (!batch) return NextResponse.json({ error: 'Batch not found' }, { status: 404 })
  const prodId = batch.product_id as string
  const { data: prod } = await supabaseAdmin.from('pos_products').select('name').eq('id', prodId).maybeSingle()
  const productName = (prod?.name as string) ?? 'Item'

  // ── MARKDOWN: file an expiry alert only — no stock move, no price change ──
  if (body.action === 'markdown') {
    const d = daysLeft(batch.expiry_date as string)
    const { data: alert } = await supabaseAdmin.from('pos_expiry_alerts').insert({
      business_id: bid, batch_id: batch.id, product_id: prodId, alert_type: 'markdown',
      days_until_expiry: d, quantity_at_risk: Number(batch.quantity_remaining) || 0,
      message: `Markdown flagged by ${acting.staff_name}: ${productName} (${batch.batch_ref}), ${Number(batch.quantity_remaining) || 0} left, ${d < 0 ? 'expired' : `${d}d left`}.`,
      acknowledged: false,
    }).select('id').maybeSingle()
    return NextResponse.json({ ok: true, action: 'markdown', alert_id: alert?.id ?? null, stock_changed: false })
  }

  // ── WASTE: atomically claim qty (partial or full) then run the canonical waste path ──
  const fullQty = Number(batch.quantity_remaining) || 0
  const wasteQty = (body.qty != null && Number(body.qty) > 0 && Number(body.qty) <= fullQty) ? Number(body.qty) : fullQty
  const newRemaining = fullQty - wasteQty
  const { data: claimed } = must(await supabaseAdmin.from('pos_product_batches')
    .update({ quantity_remaining: newRemaining }).eq('id', batch.id).eq('business_id', bid).gte('quantity_remaining', wasteQty)
    .select('id').maybeSingle(), 'pos_product_batches update')
  if (!claimed) return NextResponse.json({ ok: true, action: 'waste', idempotent: true, stock_changed: false })

  const res = await logWaste(supabaseAdmin, {
    businessId: bid, outletIdIn: batch.outlet_id as string | null, productId: prodId, productName,
    quantity: wasteQty, reason: 'expiry', staffId: acting.staff_id, staffName: acting.staff_name,
  })
  return NextResponse.json({ ok: true, action: 'waste', wasted: wasteQty, new_on_hand: res.new_on_hand, waste_id: res.waste_id, stock_changed: true })
}

export const GET = withErrorCapture('inventory/app/expiring:get', _GET)
export const POST = withErrorCapture('inventory/app/expiring:post', _POST)
