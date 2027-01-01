export const dynamic = 'force-dynamic'
export const maxDuration = 55
import { allRows } from '@/lib/pos/read-all'
import { loadItemForecasts } from '@/lib/forecast/item-forecast-load'
import { upsertByKey } from '@/lib/db/upsert-by-key'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { validateBody, zFlag, zId, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ date: z.string().optional() }).passthrough()

// M21 — an AI production plan request, or one manual plan line.
const ProductionPlanPostBody = z.object({
  ai_generate: zFlag.nullish(),
  date: z.string().nullish(),
  plan_date: z.string().nullish(),
  product_id: zId.nullish(),
  product_name: z.string().nullish(),
  planned_qty: zNumeric.nullish(),
  actual_qty: zNumeric.nullish(),
  notes: z.string().nullish(),
}).passthrough()

// M21 — the actual quantity made for one plan line.
const ProductionPlanPatchBody = z.object({
  id: zId.nullish(),
  actual_qty: zNumeric.nullish(),
  notes: z.string().nullish(),
}).passthrough()

// CANON-RAIL-1 beachhead — GET keeps its own local getBid(): its no-business response is
// `{ plans: [] }` (200), not the standard `{ error: 'No business' }` (400) withBusinessContext
// returns, so migrating it would change behavior. POST/PATCH below already use the standard
// shape and move onto the rail. Extend-never-remove: this local helper stays for GET's sake.
async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: a } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (a?.business_id) return a.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ plans: [] })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ plans: [] })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const date = searchParams.get('date') ?? new Date().toISOString().split('T')[0]
  const { data } = await supabase.from('pos_production_plans')
    .select('*').eq('business_id', bid).eq('plan_date', date).order('product_name')
  return NextResponse.json({ plans: data ?? [] })
}

async function _POST(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ProductionPlanPostBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  if (body.ai_generate) {
    const date = body.date ?? new Date().toISOString().split('T')[0]
    const dayOfWeek = new Date(date + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'long' })

    const { data: biz } = await supabaseAdmin
      .from('businesses').select('name, industry').eq('id', bid).single()
    const industry = (biz as any)?.industry ?? 'retail'
    const bizName = (biz as any)?.name ?? 'Business'

    // Get products with categories
    const { data: products } = await supabaseAdmin
      .from('pos_products')
      .select('id, name, pos_categories(name)')
      .eq('business_id', bid).eq('is_active', true).limit(100)

    // Get sales history
    const { data: sales } = await allRows(supabaseAdmin
      .from('pos_sale_items')
      .select('product_id, product_name, quantity')
      .eq('business_id', bid).order('id'))

    const productMap: Record<string, { name: string; category: string | null }> = {}
    for (const p of (products ?? [])) {
      productMap[p.id] = { name: p.name, category: (p as any).pos_categories?.name ?? null }
    }

    const totals: Record<string, { name: string; category: string | null; total: number; count: number }> = {}
    for (const s of (sales ?? [])) {
      const prod = productMap[s.product_id]
      if (!prod) continue
      if (!totals[s.product_id]) totals[s.product_id] = { name: prod.name, category: prod.category, total: 0, count: 0 }
      totals[s.product_id].total += Number(s.quantity)
      totals[s.product_id].count += 1
    }

    const productList = Object.entries(totals).map(([id, v]) => ({
      id, name: v.name, category: v.category,
      avg_qty: Math.round((v.total / Math.max(v.count, 1)) * 10) / 10
    }))

    if (productList.length === 0) {
      return NextResponse.json({ plans: [], ai: true, day: dayOfWeek, message: 'No sales data yet.' })
    }

    // Use Claude to intelligently determine which products need production planning
    // Claude knows what products are — no category needed
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

    const productJSON = JSON.stringify(productList.map(p => ({
      id: p.id, name: p.name, category: p.category ?? 'uncategorised', avg_daily_qty: p.avg_qty
    })))

    const msg = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1000,
      messages: [{
        role: 'user',
        content: `You are a production planning assistant for "${bizName}", a ${industry} business in Australia.

Today is ${dayOfWeek}. The owner wants a production plan — a list of items they need to PREPARE or MAKE today.

Here are the products sold at this business with their average daily sales quantity:
${productJSON}

Your job: Return ONLY the products that this business would actually need to PRODUCE/PREPARE/MAKE.

Rules:
- INCLUDE: food items made in-house, baked goods, prepared meals, coffee drinks, fresh items
- EXCLUDE: packaged retail items like bottled beer/wine/spirits/cider, canned drinks, energy drinks, confectionery packets, tobacco, cleaning supplies, pre-packaged snacks, anything a business would just order and resell without making it
- Use your knowledge of what these products are — "St Agnes Rum", "Monster Energy Drink", "Carlton Draught", "Quips" are retail products, NOT produced in-house
- If a ${industry} business sells these items, they buy them wholesale, not make them

Return ONLY valid JSON, no markdown:
{"producible": [{"id": "...", "name": "...", "planned_qty": <number based on avg * 1.2 buffer>, "reason": "..."}]}

If NO items are producible (e.g. a liquor store selling only packaged goods), return:
{"producible": [], "message": "All products appear to be retail/packaged items that are purchased, not produced. Production planning applies to items made in-house."}`
      }]
    })

    const raw = msg.content[0].type === 'text' ? msg.content[0].text.trim() : '{}'
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim()

    let result: { producible?: Array<{ id: string; name: string; planned_qty: number; reason: string }>; message?: string } = {}
    try { result = JSON.parse(cleaned) } catch { result = { producible: [] } }

    if (!result.producible?.length) {
      return NextResponse.json({
        plans: [],
        ai: true,
        day: dayOfWeek,
        message: result.message ?? `No in-house produced items found for ${bizName}. Production planning applies to items you make (bread, meals, coffee), not items you buy and resell (alcohol, packaged drinks, confectionery).`,
      })
    }

    // M140 — the model only says which items are made in-house. How many is a sum over the shop's own sales; without enough of them, the plain
    // average of a trading day; and when nothing is on record at all, its guess stays and is called one.
    const { items: expected } = await loadItemForecasts(bid, result.producible.map(p => p.id), { from: date, days: 1 })
    const plain = (id: string) => { const sold = (expected[id]?.last_four ?? []).filter(x => x.qty !== null); return sold.length ? sold.reduce((t, x) => t + x.qty!, 0) / sold.length : null }
    const howMany = (p: { id: string; planned_qty: number }): { qty: number; note: string | null } => {
      const f = expected[p.id], avg = plain(p.id)
      if (f?.ok) return { qty: f.qty, note: null }
      return avg ? { qty: avg, note: `Not enough sales yet for a forecast: this is the average of the last ${dayOfWeek}s.` } : { qty: p.planned_qty, note: 'No sales on record to go by: this number is a guess.' }
    }
    const plans = result.producible.map(p => ({
      business_id: bid,
      plan_date: date,
      product_id: p.id,
      product_name: p.name,
      planned_qty: Math.max(1, Math.ceil(howMany(p).qty)),
      notes: howMany(p).note ?? p.reason ?? `For ${dayOfWeek}`,
    }))

    const { error: planErr } = await upsertByKey(supabaseAdmin, 'pos_production_plans', plans, { key: ['business_id', 'plan_date', 'product_id'] })
    if (planErr) return NextResponse.json({ error: 'The plan was not saved: ' + planErr.message }, { status: 500 })

    return NextResponse.json({ plans, ai: true, day: dayOfWeek })
  }

  // Manual single item
  const { data, error } = await upsertByKey(supabaseAdmin, 'pos_production_plans', [{
    business_id: bid,
    plan_date: body.plan_date,
    product_id: body.product_id,
    product_name: body.product_name,
    planned_qty: Number(body.planned_qty ?? 0),
    actual_qty: body.actual_qty != null ? Number(body.actual_qty) : null,
    notes: body.notes ?? null,
    updated_at: new Date().toISOString(),
  }], { key: ['business_id', 'plan_date', 'product_id'], select: '*' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ plan: data[0] ?? null })
}

// SECURITY-CRITICAL-4 (1.4) fixed this by scoping the update to business_id, not just the
// client-supplied body.id. CANON-RAIL-1 subsumes that manual fix: withBusinessContext now
// resolves+verifies business_id before this handler ever runs, on the canonical resolver.
async function _PATCH(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, ProductionPlanPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { data, error } = await supabaseAdmin.from('pos_production_plans')
    .update({ actual_qty: body.actual_qty, notes: body.notes, updated_at: new Date().toISOString() })
    .eq('id', body.id).eq('business_id', bid).select().maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Plan not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/production-plan', _GET)
export const POST = withBusinessContext('pos/production-plan', _POST)
export const PATCH = withBusinessContext('pos/production-plan', _PATCH)
