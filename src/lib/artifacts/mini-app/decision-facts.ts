// SIM-1 — the extra ledger figures a decision needs: the products the owner is asking about (price, unit
// cost, weekly units, stock by outlet) and a few rates worked out from figures already in the ledger.
//
// Nothing is computed a new way. Units per week and unit cost come from computeVelocity (completed sales,
// net of returns; cost through resolveCostBatch, so a back-calculated price x 0.4 is UNKNOWN), stock from
// pos_outlet_inventory, price from pos_products. Anything missing is a null figure: the tool then asks.

import { allRows } from '@/lib/pos/read-all'
import type { ArtifactLedger, LedgerFigure } from '../types'
import type { TurnLedger } from '@/lib/aria/evidence/ledger'
import { ENOUGH_MOVES, type PriceMoves } from '@/lib/pricing/price-moves'

export interface DecisionProduct {
  id: string; name: string; category: string | null; price: number | null
  cost: number | null; cost_source: string
  units: number | null
  stock: { outlet: string; on_hand: number }[]
  /** Units in a case, when recorded for an outlet. */
  per_case: number | null
  /** M214 — what its past price changes did. Read only for the items asked about. */
  moves?: PriceMoves
}
export interface DecisionSource { products: DecisionProduct[]; window: { start: string; end: string; days: number } | null }

/** Fewer days of sales than this say nothing about a normal week. */
export const MIN_WINDOW_DAYS = 7
const MAX_MATCHES = 6

const STOP = new Set('the and for our are with from that this what should would could can will more less better worth afford have need price prices cost costs stock order buy sell another extra new raise increase week weekly month day days shop store cafe'.split(' '))
const words = (s: string): string[] => [...new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(w => w.replace(/(ies)$/, 'y').replace(/(?<=[a-z]{3})s$/, '')))]

/** The products (and one category) the owner's words point at. Pure. */
export function matchProducts(request: string, all: DecisionProduct[]): { products: DecisionProduct[]; category: string | null } {
  const ask = words(request)
  if (!ask.length) return { products: [], category: null }
  const cats = [...new Set(all.map(p => p.category).filter((c): c is string => !!c))]
  const category = cats.find(c => words(c).some(w => ask.includes(w))) ?? null
  const scored = all.map(p => { const w = words(p.name); const hit = w.filter(x => ask.includes(x)).length; return { p, s: hit ? hit / w.length : 0 } }).filter(x => x.s > 0)
  scored.sort((a, b) => b.s - a.s || (b.p.units ?? 0) - (a.p.units ?? 0))
  const best = scored[0]?.s ?? 0
  let products = scored.filter(x => x.s >= best * 0.6).map(x => x.p)
  if (!products.length && category) products = all.filter(p => p.category === category).sort((a, b) => (b.units ?? 0) - (a.units ?? 0))
  return { products: products.slice(0, MAX_MATCHES), category }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 28)
const r2 = (n: number) => Math.round(n * 100) / 100

/** Add the decision figures to a ledger. Pure apart from recording its sources on `turn`. Returns the keys added. */
export function addDecisionFacts(ledger: ArtifactLedger, turn: TurnLedger, request: string, src: DecisionSource | null, keepKeys: string[] = []): string[] {
  const added: string[] = []
  const at = ledger.generated_at
  const fig = (key: string, label: string, value: number | null, unit: LedgerFigure['unit'], source_id: string) => {
    if (ledger.figures[key]) return
    ledger.figures[key] = { key, label, value: value !== null && Number.isFinite(value) ? value : null, unit, source_id, as_of: at }
    added.push(key)
  }
  const val = (k: string): number | null => { const v = ledger.figures[k]?.value; return typeof v === 'number' ? v : null }
  const div = (a: number | null, b: number | null) => (a !== null && b !== null && b > 0 ? r2(a / b) : null)

  // Rates from two figures the ledger already holds; unknown when either side is.
  const rates = {
    average_sale: div(val('takings_last_28d'), val('sales_count_last_28d')),
    takings_per_week: div(val('takings_last_28d'), 4),
    sales_per_week: div(val('sales_count_last_28d'), 4),
    labour_cost_per_hour: div(val('labour_cost_7d'), val('labour_hours_7d')),
  }
  const rid = turn.record({ sourceId: 'derived:decision_rates', toolName: 'decisionRates', params: { from: ['takings_last_28d', 'sales_count_last_28d', 'labour_cost_7d', 'labour_hours_7d'] }, result: rates, computedAt: at })
  fig('average_sale', 'Average sale, last 28 days', rates.average_sale, 'AUD', rid)
  fig('takings_per_week', 'Takings per week, average of last 28 days', rates.takings_per_week, 'AUD', rid)
  fig('sales_per_week', 'Sales per week, average of last 28 days', rates.sales_per_week, 'count', rid)
  fig('labour_cost_per_hour', 'Labour cost per hour, last 7 days', rates.labour_cost_per_hour, 'AUD', rid)

  if (!src) return added
  const m = matchProducts(request, src.products)
  // A stored tool keeps the products its inputs already read, whatever the latest change request said.
  const kept = src.products.filter(p => { const s = slug(p.name); return s && keepKeys.some(k => k === 'price_' + s || k === 'cost_' + s || k === 'weekly_' + s || k === 'case_' + s || k.startsWith('stock_' + s)) })
  m.products = [...new Set([...kept, ...m.products])].slice(0, MAX_MATCHES + kept.length)
  m.category = src.products.map(p => p.category).find(c => c && keepKeys.some(k => k === 'category_price_' + slug(c) || k === 'category_cost_' + slug(c) || k === 'category_weekly_' + slug(c))) ?? m.category
  const days = src.window && src.window.days >= MIN_WINDOW_DAYS ? src.window.days : null
  const weekly = (u: number | null) => (days && u !== null ? r2((u / days) * 7) : null)
  const span = src.window && days ? ', ' + src.window.days + ' days to ' + src.window.end.split('-').reverse().join('/') : ''
  if (m.products.length) {
    const sid = turn.record({ sourceId: 'decision_products', toolName: 'computeVelocity', params: { products: m.products.map(p => p.id) }, result: { products: m.products, window: src.window }, computedAt: at })
    const used = new Set<string>()
    for (const p of m.products) {
      let s = slug(p.name); if (!s || used.has(s)) s = (s || 'item') + '_' + (used.size + 1)
      used.add(s)
      fig('price_' + s, p.name + ' — price', p.price, 'AUD', sid)
      const est = p.cost_source === 'catalogue'
      fig('cost_' + s, p.name + ' — unit cost' + (est ? ' (estimated from your catalogue)' : p.cost_source === 'last_delivery' ? ' (last delivery)' : p.cost_source === 'purchase_order' ? ' (purchase order)' : ''), p.cost, 'AUD', sid)
      fig('weekly_' + s, p.name + ' — sold per week' + span, weekly(p.units), 'count', sid)
      // M214 — measured, or left blank with how many there were. Never a figure from a model or an industry average.
      if (p.moves) { const n = p.moves.moves.length; fig('qty_change_' + s, p.name + (p.moves.per_pct ? ` — % change in amount sold for each 1% the price goes up, middle of ${n} past price changes` : ` — % change in amount sold for each 1% the price goes up (${n} past price ${n === 1 ? 'change' : 'changes'} measured, ${ENOUGH_MOVES} needed to tell)`), p.moves.per_pct?.mid ?? null, 'percent', sid) }
      if (p.per_case && p.per_case > 1) fig('case_' + s, p.name + ' — units in a case', p.per_case, 'count', sid)
      for (const o of p.stock.slice(0, 4)) fig('stock_' + s + (p.stock.length > 1 ? '_' + slug(o.outlet).slice(0, 16) : ''), p.name + ' — on hand' + (p.stock.length > 1 ? ' at ' + o.outlet : ''), o.on_hand, 'count', sid)
    }
  }
  if (m.category) {
    // A category counts only products with both a price and sales; the average price is weighted by units.
    const inCat = src.products.filter(p => p.category === m.category && p.price !== null && p.units !== null && p.units > 0)
    const units = inCat.reduce((a, p) => a + p.units!, 0)
    const costed = inCat.filter(p => p.cost !== null)
    const covered = costed.reduce((a, p) => a + p.units!, 0)
    const cat = {
      units, avg_price: units > 0 ? r2(inCat.reduce((a, p) => a + p.price! * p.units!, 0) / units) : null,
      // An average cost over half the range would be a different range's cost: every unit must be costed.
      avg_cost: units > 0 && covered === units ? r2(costed.reduce((a, p) => a + p.cost! * p.units!, 0) / units) : null,
    }
    const cid = turn.record({ sourceId: 'derived:decision_category', toolName: 'decisionRates', params: { category: m.category, products: inCat.length }, result: cat, computedAt: at })
    const s = slug(m.category)
    fig('category_price_' + s, m.category + ' — average price, weighted by sales', cat.avg_price, 'AUD', cid)
    fig('category_cost_' + s, m.category + ' — average unit cost' + (costed.some(p => p.cost_source === 'catalogue') ? ' (partly estimated from your catalogue)' : ''), cat.avg_cost, 'AUD', cid)
    fig('category_weekly_' + s, m.category + ' — sold per week' + span, weekly(units > 0 ? units : null), 'count', cid)
  }
  return added
}

/** The real source. Throws on a failed read (the caller names it); never an empty that reads as "none". */
export async function readDecisionSource(businessId: string, ask = ''): Promise<DecisionSource> {
  const [{ supabaseAdmin }, { computeVelocity }, { resolveCostBatch }, { resolveOutletId }] = await Promise.all([
    import('@/lib/supabase-admin'), import('@/lib/inventory/velocity'), import('@/lib/inventory/resolve-cost'), import('@/lib/inventory/outlet-stock'),
  ])
  const outletId = await resolveOutletId(supabaseAdmin, businessId)
  const [prods, inv, outs, vel, costs] = await Promise.all([
    allRows(supabaseAdmin.from('pos_products').select('id, name, price, category').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id')),
    allRows(supabaseAdmin.from('pos_outlet_inventory').select('product_id, outlet_id, items_on_hand, items_per_case').eq('business_id', businessId).order('id')),
    supabaseAdmin.from('pos_outlets').select('id, name').eq('business_id', businessId).limit(50),
    computeVelocity(supabaseAdmin, businessId),
    resolveCostBatch(supabaseAdmin, businessId, outletId),
  ])
  if (prods.error) throw new Error('products: ' + prods.error.message)
  if (inv.error) throw new Error('stock: ' + inv.error.message)
  if (outs.error) throw new Error('outlets: ' + outs.error.message)
  const outletName = new Map((outs.data ?? []).map(o => [String(o.id), String(o.name ?? 'Outlet')]))
  const sold = new Map(vel.rows.map(r => [r.product_id, r.units_window]))
  const stock = new Map<string, DecisionProduct['stock']>(), perCase = new Map<string, number>()
  for (const r of inv.data ?? []) {
    const id = String(r.product_id)
    if (typeof r.items_on_hand === 'number') stock.set(id, [...(stock.get(id) ?? []), { outlet: outletName.get(String(r.outlet_id)) ?? 'Outlet', on_hand: r.items_on_hand }])
    if (Number(r.items_per_case) > 1) perCase.set(id, Number(r.items_per_case))
  }
  const source: DecisionSource = {
    window: vel.window.days > 0 ? vel.window : null,
    products: (prods.data ?? []).map(p => {
      const id = String(p.id), c = costs.get(id)
      return {
        id, name: String(p.name ?? ''), category: (p.category as string | null) ?? null,
        price: p.price === null || p.price === undefined ? null : Number(p.price),
        cost: c?.cost ?? null, cost_source: c?.source ?? 'unknown',
        // No sales at all in the business is unknown; a product with none beside others that sold is a real 0.
        units: vel.rows.length ? sold.get(id) ?? 0 : null,
        stock: stock.get(id) ?? [], per_case: perCase.get(id) ?? null,
      }
    }),
  }
  // Only a question about a price needs a year of sales read. Without it the tool is what it was before.
  const about = /pric|charg|rais|increas|cheap|discount|mark.?up|margin/i.test(ask) ? matchProducts(ask, source.products).products : []
  if (about.length) {
    try { const { loadPriceMoves } = await import('@/lib/pricing/price-moves-load'), m = await loadPriceMoves(businessId, about.map(p => p.id)); for (const p of about) p.moves = m.get(p.id) }
    catch (e) { console.error('[decision-facts] past price changes not read:', (e as Error).message) }
  }
  return source
}
