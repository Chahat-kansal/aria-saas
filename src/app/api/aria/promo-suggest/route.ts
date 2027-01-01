export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ariaInvoke } from '@/lib/aria/invoke'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { COST_NOT_RECORDED } from '@/lib/aria/business-rules'
import { checkPromoDraft } from '@/lib/promotions/promo-check-load'

// M21 — an optional product to build the promotion around; the one caller sends no body at all. The handler keeps its own messages.
const PromoSuggestBody = z.object({
  product_id: z.string().nullish(),
  productId: z.string().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateOptionalBody(req, PromoSuggestBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  let resolvedProductId: string | undefined = body.product_id || body.productId || undefined
  let taskHint: string | undefined

  // Multi-candidate selection when no productId provided
  if (!resolvedProductId) {
    const cutoff = new Date(Date.now() - 28 * 86400_000).toISOString()
    const { data: items } = await allRows(supabase
      .from('pos_sale_items')
      .select('product_id, quantity, pos_products!inner(id, name, price, alcohol_percentage, age_restricted, category)')
      .eq('pos_products.business_id', bid)
      .gte('created_at', cutoff).order('id'))

    const byProduct = new Map<string, { units: number; product: Record<string, unknown> }>()
    for (const item of items ?? []) {
      const pid = item.product_id
      if (!pid || !item.pos_products) continue
      const prod = Array.isArray(item.pos_products) ? item.pos_products[0] : item.pos_products
      if (!prod) continue
      const cur = byProduct.get(pid) ?? { units: 0, product: prod as Record<string, unknown> }
      cur.units += Number(item.quantity) || 0
      byProduct.set(pid, cur)
    }

    // SUBSTRATE-1 FIX B — cost through the canonical resolver. Coercing a missing cost to 0 made an
    // unrecorded cost a 100% margin, which ranked exactly those products FIRST for a discount.
    // An unknown-cost product is now not a candidate at all.
    const costMap = await resolveCostBatch(supabase, bid, null)
    let unknownCost = 0
    const candidates = [...byProduct.values()].flatMap(v => {
      const price = Number(v.product.price) || 0
      const cost = costMap.get(String(v.product.id))?.cost ?? null
      if (cost == null || !(cost > 0)) { unknownCost++; return [] }
      const margin = price - cost
      const score = margin * v.units
      return [{ id: String(v.product.id), name: String(v.product.name), score, margin_pct: price > 0 ? margin / price * 100 : 0, units_28d: v.units }]
    }).filter(c => c.score > 0 && c.margin_pct > 15).sort((a, b) => b.score - a.score).slice(0, 5)

    if (candidates.length === 0) {
      return NextResponse.json({
        suggestion: null,
        reason: unknownCost > 0
          ? `No products with sufficient sales and margin (${COST_NOT_RECORDED} on ${unknownCost} selling product${unknownCost === 1 ? '' : 's'}).`
          : 'No products with sufficient sales and margin.',
      })
    }
    // MB6 — a sold out item, or one already on offer, is not worth an idea. The best one left is used.
    const passed: typeof candidates = [], put_aside: string[] = []
    for (const c of candidates) {
      const check = await checkPromoDraft(bid, { product_ids: [c.id] }), stop = check.problems.find(p => /sold out|another offer/.test(p))
      if (stop) put_aside.push(stop); else passed.push(c)
    }
    if (!passed.length) return NextResponse.json({ suggestion: null, reason: 'Nothing to put on offer right now: ' + put_aside.join(' ') })
    candidates.splice(0, candidates.length, ...passed)
    resolvedProductId = candidates[0].id
    taskHint = `Top promotion candidates (margin × velocity):\n${candidates.map((c, i) => `${i + 1}. ${c.name} — ${c.margin_pct.toFixed(0)}% margin, ${c.units_28d} units/28d`).join('\n')}`
  }

  const result = await ariaInvoke('promo', bid, { productId: resolvedProductId, taskHint, includeWeather: true })
  const rec = result.recommendation
  const check = rec ? await checkPromoDraft(bid, { payload: { ...rec.payload, type: rec.payload?.type ?? rec.type, target_product_id: rec.payload?.target_product_id ?? resolvedProductId } }) : null
  return NextResponse.json({
    suggestion: result.recommendation ? {
      check,
      type: result.recommendation.type,
      title: result.recommendation.title,
      description: result.recommendation.description,
      rationale: result.recommendation.rationale,
      confidence: result.recommendation.confidence,
      estimated_impact: result.recommendation.estimated_impact_dollars,
      payload: result.recommendation.payload,
    } : null,
    reason: result.reason,
    cost_cents: result.total_cost_cents,
  })
}

export const POST = withErrorCapture('aria/promo-suggest', _POST)
