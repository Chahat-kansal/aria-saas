import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import type { SupabaseClient } from '@supabase/supabase-js'
import { caseSize, unitCostOf, type OrderLineFigures } from '@/lib/orders/case-lines'
import type { Grounding } from '@/lib/aria/compute/provenance'

// INV-COST-1 — one trustworthy "current unit cost" per (product, outlet). GROUNDING-TEETH: a cost is only
// ever a REAL number from one of the known sources; an absent/zero cost is reported as `unknown` (NULL),
// never silently treated as 0 and never fabricated. The resolver returns its provenance so the UI/AI can
// say where the number came from ("from last delivery" vs "catalogue" vs "unknown").
//
// Resolution order (documented + locked):
//   1. pos_outlet_inventory.item_cost                 (per-outlet actual)         if > 0
//   2. pos_outlet_inventory.last_item_cost             (per-outlet last receipt)  if > 0
//   3. pos_purchase_order_lines.confirmed_price        (latest confirmed PO)      if > 0
//   4. pos_purchase_order_lines.last_purchase_price    (latest PO line's last price) if > 0
//   5. pos_products.cost_price                         (business-level catalogue) if > 0
//   6. else NULL → 'unknown'
//
// INTEL-COMPUTE-1 — tiers 3/4 (purchase-order history) were previously only checked by a separate,
// divergent resolver (src/lib/orders/resolve-unit-cost.ts's resolveUnitCost) that, once PO history
// came up empty too, fabricated a cost as `price * 0.6` rather than reporting unknown. That resolver
// now delegates here instead of reimplementing its own chain — this is the one place a "real cost"
// can come from PO history, and it never fabricates.

// Provenance labels are owner-facing: 'outlet' (per-outlet actual item_cost), 'last_delivery'
// (last receipt cost), 'purchase_order' (latest confirmed/last PO line price), 'catalogue'
// (business-level cost_price), 'unknown' (no resolvable cost).
export type CostSource = 'outlet' | 'last_delivery' | 'purchase_order' | 'catalogue' | 'unknown'
export interface ResolvedCost { cost: number | null; source: CostSource; grounding: Grounding | null }

// INTEL-TRUTH-1 — maps each resolution tier to a Business Truth type. 'outlet' is today's actual
// per-outlet cost (verified). 'last_delivery'/'purchase_order' are real recorded prices, but using
// them as the CURRENT cost assumes nothing has changed since (one step removed — derived).
// 'catalogue' (pos_products.cost_price) is a manually-maintained reference figure not tied to any
// specific transaction — the weakest tier before giving up, matching provenance.ts's own worked
// example for 'estimated' ("a resolved cost falling back to an estimate"). 'unknown' has no cost at
// all, so it carries no grounding — callers must handle null explicitly, never default it.
const SOURCE_GROUNDING: Record<CostSource, Grounding | null> = {
  outlet: 'verified',
  last_delivery: 'derived',
  purchase_order: 'derived',
  catalogue: 'estimated',
  unknown: null,
}

/**
 * MS9 PHASE 2 — the owner-facing phrase for each tier, exported from the ONE place the tier
 * vocabulary lives so no surface grows its own copy. InventoryValuePanel already had a private
 * SOURCE_META map, and it was missing 'purchase_order' entirely — so the moment phase 1 let a PO
 * price win (Cortado, Turmeric Latte), any row rendering that source would have crashed the panel
 * on `undefined.label`. A Record<CostSource, …> makes a missing tier a compile error instead.
 *
 * Phrases are calibrated to trust, not jargon: an owner should read HOW MUCH to believe the
 * number, which is the thing no POS tells them.
 */
export const COST_SOURCE_LABEL: Record<CostSource, string> = {
  outlet: 'from your recorded outlet cost',
  last_delivery: 'from your last delivery',
  purchase_order: 'from your purchase order',
  catalogue: 'estimated from your catalogue',
  unknown: 'no cost recorded',
}

/**
 * MS9 PHASE 3 — THE 60% TELL.
 *
 * A cost that is exactly 40% of the sell price is almost certainly back-calculated from the price,
 * not recorded from a purchase. Sip's data proves it at scale: 73 of 83 costed products carry
 * cost_price = price × 0.4 TO THE CENT — residue of the fabricated price*0.6 fallback that
 * INTEL-COMPUTE removed from the code in July without correcting the rows it had already written.
 * Every one of those products reports a margin of exactly 60.0%, which is how a fabrication hides:
 * it looks like a remarkably consistent business.
 *
 * Detection and disclosure ONLY. Nothing auto-corrects, nothing bulk-edits, nothing guesses a
 * replacement — the column is the owner's data, and the honest move is to say "this looks derived,
 * here is where to record the real one".
 *
 * Tolerance is half a cent: the signature was written by exact multiplication, so a real recorded
 * cost that happens to sit near 40% (Apple Juice's true $2.50 against $6.00 is 41.7%) clears it.
 */
export function looksBackCalculatedCost(price: unknown, costPrice: unknown): boolean {
  const p = pos(price)
  const c = pos(costPrice)
  if (p == null || c == null) return false
  return Math.abs(c - p * 0.4) < 0.005
}

function pos(n: unknown): number | null {
  const v = Number(n)
  return Number.isFinite(v) && v > 0 ? v : null
}

/**
 * Pure resolver over already-fetched values.
 *
 * SUBSTRATE move 1 (19 Dec 2026) — A BACK-CALCULATED CATALOGUE COST IS UNKNOWN, NOT AN ESTIMATE.
 * Live count at fix time (read-only MCP): Sip has 73 of 95 products with cost_price = round(price × 0.4, 2)
 * to the cent; the other three businesses have 0. Nothing in the repo ever recorded those as costs — the
 * cafe seeders wrote `price * 0.4` whenever the seed menu had no cost (it has none), and the removed
 * price*0.6 fallback wrote the rest. MS9 phase 3 only DISCLOSED the signature; every margin, gross profit
 * and cost-based card computed through this resolver still used it and read ~60% by construction.
 * When the caller passes `price` and the catalogue figure carries the signature, the tier is skipped and
 * the result is `unknown` (GROUNDING-TEETH: render unknown, never a substitute). Recorded transaction
 * tiers (outlet / delivery / PO) are never second-guessed. The stored row is not touched.
 * Known limit: a REAL cost that happens to be exactly 40% of price to the half-cent is also treated as
 * unknown — the clean fix is a provenance column (cost_source), which is DDL and parked.
 */
export function resolveCost(input: { item_cost?: unknown; last_item_cost?: unknown; po_confirmed_price?: unknown; po_last_purchase_price?: unknown; cost_price?: unknown; price?: unknown }): ResolvedCost {
  const ic = pos(input.item_cost)
  if (ic != null) return { cost: ic, source: 'outlet', grounding: SOURCE_GROUNDING.outlet }
  const lic = pos(input.last_item_cost)
  if (lic != null) return { cost: lic, source: 'last_delivery', grounding: SOURCE_GROUNDING.last_delivery }
  const pc = pos(input.po_confirmed_price)
  if (pc != null) return { cost: pc, source: 'purchase_order', grounding: SOURCE_GROUNDING.purchase_order }
  const plp = pos(input.po_last_purchase_price)
  if (plp != null) return { cost: plp, source: 'purchase_order', grounding: SOURCE_GROUNDING.purchase_order }
  const cp = pos(input.cost_price)
  if (cp != null && !looksBackCalculatedCost(input.price, cp)) return { cost: cp, source: 'catalogue', grounding: SOURCE_GROUNDING.catalogue }
  return { cost: null, source: 'unknown', grounding: null }
}

// M116 — the prices on an order line are for a CASE when the line is in cases. They were used as the cost of one.
// A case line whose case size is not recorded has no known unit cost, so it answers nothing.
const PO_LINE = 'product_id, unit, quantity_cases, quantity_items, quantity, unit_cost, total_cost, confirmed_price, last_purchase_price, created_at, pos_products(unit, purchase_uom, purchase_uom_qty)'
type PoLine = OrderLineFigures & { pos_products?: unknown }
function perUnit(l: PoLine): { confirmed_price: number | null; last_purchase_price: number | null } {
  const p = (Array.isArray(l.pos_products) ? l.pos_products[0] : l.pos_products) as Parameters<typeof caseSize>[0]
  const size = caseSize(p), single = l.unit !== 'case'
  const one = (price: unknown) => (single ? pos(price) : unitCostOf({ ...l, unit_cost: null }, size, price as number | null))
  return { confirmed_price: pos(l.unit_cost) ?? one(l.confirmed_price), last_purchase_price: one(l.last_purchase_price) }
}

/**
 * Latest PO price for a product, only queried when outlet/catalogue costs are both unknown.
 *
 * MS8 PHASE 2 — THIS TIER HAD NEVER RETURNED A COST, because it read the wrong table.
 *
 * It queried `pos_purchase_order_lines`, which holds **0 rows**. The system's only recorded
 * purchase costs live in `pos_purchase_order_items.unit_cost` — **5 rows, all populated**. So the
 * one tier backed by an actual supplier transaction was invisible to the resolver, and any product
 * without an outlet or catalogue cost resolved to `unknown` even when a real purchase price existed.
 *
 * Both tables are now consulted, `lines` first: it carries the richer vocabulary
 * (confirmed_price vs last_purchase_price) and is the newer schema, so if it ever gains rows it
 * keeps precedence and nothing about existing behaviour changes. `items` is the fallback that
 * actually has data today.
 *
 * `items` carries no business_id — it scopes through its parent order — so it is joined to
 * pos_purchase_orders and filtered there. Ordering is by the ORDER's created_at, since the line
 * rows have no timestamp of their own.
 */
async function latestPoLinePrice(supabase: SupabaseClient, businessId: string, productId: string): Promise<{ po_confirmed_price?: unknown; po_last_purchase_price?: unknown }> {
  const { data: line } = await supabase.from('pos_purchase_order_lines')
    .select(PO_LINE)
    .eq('business_id', businessId).eq('product_id', productId)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  const per = line ? perUnit(line as unknown as PoLine) : null
  if (per && (per.confirmed_price != null || per.last_purchase_price != null)) {
    return { po_confirmed_price: per.confirmed_price, po_last_purchase_price: per.last_purchase_price }
  }

  const { data: item } = await supabase.from('pos_purchase_order_items')
    .select('unit_cost, pos_purchase_orders!inner(business_id, created_at)')
    .eq('product_id', productId)
    .eq('pos_purchase_orders.business_id', businessId)
    .order('pos_purchase_orders(created_at)', { ascending: false })
    .limit(1).maybeSingle()
  // A received PO line's unit_cost is a price actually paid, so it maps to the same tier as a
  // confirmed_price rather than to the softer last_purchase_price.
  return { po_confirmed_price: item?.unit_cost }
}

/**
 * Resolve one product's current unit cost at an outlet.
 *
 * MS9 PHASE 1 — THE ORCHESTRATOR NOW HONOURS THE RESOLVER'S OWN DOCUMENTED ORDER.
 *
 * The pure resolveCost() has always ranked a purchase-order price (tiers 3–4) above the catalogue
 * cost_price (tier 5) — the header calls that order "documented + locked". But THIS function only
 * fetched the PO price after outlet AND catalogue had both failed, so whenever a catalogue figure
 * existed, the recorded transaction was never even loaded and the estimate won by default.
 *
 * On live data that inverted reality: cost_price is a fabricated price × 0.4 back-calculation on
 * 73 of 83 costed products (residue of the price*0.6 fallback INTEL-COMPUTE removed from the CODE
 * in July — the data it had written was never corrected). Every margin computed through it was
 * definitionally ~60%. Cortado's real margin is 40.0%; the resolver reported 60.0%.
 *
 * Now: outlet tiers are tried first (cheap, and still the strongest evidence); if they miss, the
 * PO price is FETCHED and handed to the pure resolver TOGETHER with the catalogue figure, and the
 * locked order decides. The stored cost_price is not touched — it is the owner's data, and phase 3
 * surfaces its fabricated-looking shape rather than silently editing it.
 */
export async function resolveCostFor(supabase: SupabaseClient, businessId: string, productId: string, outletId: string | null): Promise<ResolvedCost> {
  const { data: prod } = await supabase.from('pos_products').select('cost_price, price').eq('id', productId).eq('business_id', businessId).maybeSingle()
  let oi: { item_cost?: unknown; last_item_cost?: unknown } = {}
  if (outletId) {
    const { data } = await supabase.from('pos_outlet_inventory').select('item_cost, last_item_cost')
      .eq('business_id', businessId).eq('product_id', productId).eq('outlet_id', outletId).maybeSingle()
    oi = data ?? {}
  }
  // Outlet tiers only — deliberately WITHOUT cost_price, so a catalogue estimate cannot answer
  // before the recorded transaction has been looked for.
  const outletOnly = resolveCost({ item_cost: oi.item_cost, last_item_cost: oi.last_item_cost })
  if (outletOnly.source !== 'unknown') return outletOnly
  const po = await latestPoLinePrice(supabase, businessId, productId)
  return resolveCost({ ...po, cost_price: prod?.cost_price, price: prod?.price })
}

/**
 * Batch-resolve cost for every product at an outlet → Map<product_id, ResolvedCost>.
 *
 * MS9 PHASE 1 — same orchestrator fix as resolveCostFor: the PO passes now run for every product
 * the OUTLET tiers could not answer, not just the ones catalogue also failed on. Before this, a
 * catalogue estimate short-circuited the recorded transaction, and since cost_price is a
 * fabricated price × 0.4 on 73 of 83 costed rows, the fabricated figure won everywhere. The pure
 * resolver has always ranked PO above catalogue; the batch simply never gave it the PO data.
 *
 * Query cost is unchanged in shape: still at most one pass over each PO table, with an .in() list
 * that is larger (products without an outlet cost, rather than products without any cost). On live
 * data that is 73 ids instead of ~10 — one query either way.
 */
export async function resolveCostBatch(supabase: SupabaseClient, businessId: string, outletId: string | null, only?: readonly string[]): Promise<Map<string, ResolvedCost>> {
  // `only` (M112): a cart, a delivery or one supplier's list asks about its own products, not the whole catalogue.
  if (only && !only.length) return new Map()
  const { data: products } = only
    ? await allRowsFor(only, some => supabase.from('pos_products').select('id, cost_price, price').eq('business_id', businessId).in('id', some).order('id'))
    : await allRows(supabase.from('pos_products').select('id, cost_price, price').eq('business_id', businessId).order('id'))
  const oiMap = new Map<string, { item_cost?: unknown; last_item_cost?: unknown }>()
  if (outletId) {
    const { data: inv } = only
      ? await allRowsFor(only, some => supabase.from('pos_outlet_inventory').select('product_id, item_cost, last_item_cost')
        .eq('business_id', businessId).eq('outlet_id', outletId).in('product_id', some).order('id'))
      : await allRows(supabase.from('pos_outlet_inventory').select('product_id, item_cost, last_item_cost')
        .eq('business_id', businessId).eq('outlet_id', outletId).order('id'))
    for (const r of inv ?? []) oiMap.set(r.product_id as string, { item_cost: r.item_cost, last_item_cost: r.last_item_cost })
  }

  const out = new Map<string, ResolvedCost>()
  const catalogueByProduct = new Map<string, unknown>()
  const priceByProduct = new Map<string, unknown>()
  // Pass 1 — outlet tiers ONLY. cost_price is deliberately withheld here so an estimate cannot
  // answer before the recorded transaction has been looked for.
  const needPo: string[] = []
  for (const p of products ?? []) {
    const pid = p.id as string
    catalogueByProduct.set(pid, p.cost_price)
    priceByProduct.set(pid, p.price)
    const oi = oiMap.get(pid) ?? {}
    const outletOnly = resolveCost({ item_cost: oi.item_cost, last_item_cost: oi.last_item_cost })
    if (outletOnly.source !== 'unknown') {
      out.set(pid, outletOnly)
    } else {
      needPo.push(pid)
    }
  }

  // Pass 2 — PO prices for everything the outlet tiers missed. Lines first (richer vocabulary,
  // newer schema), then items (where the data actually lives today — MS8 phase 2).
  const poByProduct = new Map<string, { confirmed_price?: unknown; last_purchase_price?: unknown }>()
  if (needPo.length) {
    const { data: lines } = await allRows(supabase.from('pos_purchase_order_lines')
      .select(PO_LINE)
      .eq('business_id', businessId).in('product_id', needPo)
      .order('created_at', { ascending: false }).order('id'))
    for (const l of (lines ?? []) as unknown as Array<PoLine & { product_id: string }>) {
      const pid = l.product_id
      const per = perUnit(l)
      if (!poByProduct.has(pid) && (per.confirmed_price != null || per.last_purchase_price != null)) poByProduct.set(pid, per)
    }

    const missingFromLines = needPo.filter(pid => !poByProduct.has(pid))
    if (missingFromLines.length) {
      const { data: items } = await allRowsFor(missingFromLines, some => supabase.from('pos_purchase_order_items')
        .select('product_id, unit_cost, pos_purchase_orders!inner(business_id, created_at)')
        .in('product_id', some)
        .eq('pos_purchase_orders.business_id', businessId)
        .order('pos_purchase_orders(created_at)', { ascending: false }).order('id'))
      for (const it of items ?? []) {
        const pid = it.product_id as string
        if (!poByProduct.has(pid)) poByProduct.set(pid, { confirmed_price: it.unit_cost })
      }
    }
  }

  // Pass 3 — final resolution for the outlet-missed products: PO price and catalogue together,
  // with the pure resolver's locked order (PO above catalogue) actually deciding.
  for (const pid of needPo) {
    const po = poByProduct.get(pid) ?? {}
    out.set(pid, resolveCost({
      po_confirmed_price: po.confirmed_price,
      po_last_purchase_price: po.last_purchase_price,
      cost_price: catalogueByProduct.get(pid),
      price: priceByProduct.get(pid),
    }))
  }

  return out
}

/**
 * CAPTURE-ON-RECEIVE — write the REAL receipt unit cost onto the per-outlet inventory row (item_cost =
 * current, last_item_cost = last delivery). Only ever writes a positive cost — a missing/zero receipt cost
 * is ignored (never overwrites a real cost with 0, never fabricates). No-op if the outlet row is absent.
 */
export async function captureReceiptCost(supabase: SupabaseClient, params: { businessId: string; outletId: string | null; productId: string; unitCost: number | null | undefined }): Promise<void> {
  const cost = pos(params.unitCost)
  if (cost == null || !params.outletId || !params.productId) return
  const { data: row } = await supabase.from('pos_outlet_inventory').select('id')
    .eq('business_id', params.businessId).eq('product_id', params.productId).eq('outlet_id', params.outletId).maybeSingle()
  if (!row?.id) return
  noted(await supabase.from('pos_outlet_inventory').update({ item_cost: cost, last_item_cost: cost, updated_at: new Date().toISOString() }).eq('id', row.id), 'pos_outlet_inventory update')
}

/** Owner-facing "costs needed" — products whose cost resolves to unknown at this outlet. */
/**
 * MS11 PHASE 3 — WHAT THE OWNER SEES ABOUT THEIR OWN COSTS.
 *
 * Most of this catalogue's costs are cost_price = price × 0.4 to the cent — the residue of a
 * removed price*0.6 fallback, not figures anyone recorded (72 of 76 active costed products at
 * MCP-verified count, 2026-08-19). Every margin computed over one is 60% BY CONSTRUCTION.
 * The owner had never been told. This helper is the live aggregate behind that disclosure:
 * counted from the database AT CALL TIME, never a hardcoded number.
 */
export interface CostQualitySummary {
  active_products: number
  active_costed: number
  derived_count: number
  no_cost_count: number
  derived: Array<{ id: string; name: string; price: number; cost_price: number }>
}

export async function summariseCostQuality(supabase: SupabaseClient, businessId: string): Promise<CostQualitySummary> {
  const { data } = await allRows(supabase.from('pos_products')
    .select('id, name, price, cost_price')
    .eq('business_id', businessId).eq('is_active', true).order('id'))
  const rows = data ?? []
  const derived: CostQualitySummary['derived'] = []
  let costed = 0
  for (const r of rows) {
    const cp = Number(r.cost_price)
    if (Number.isFinite(cp) && cp > 0) {
      costed++
      if (looksBackCalculatedCost(r.price, r.cost_price)) {
        derived.push({ id: r.id as string, name: (r.name as string) ?? 'Item', price: Number(r.price) || 0, cost_price: cp })
      }
    }
  }
  derived.sort((a, b) => b.price - a.price)
  return {
    active_products: rows.length,
    active_costed: costed,
    derived_count: derived.length,
    no_cost_count: rows.length - costed,
    derived,
  }
}

export async function listMissingCosts(supabase: SupabaseClient, businessId: string, outletId: string | null): Promise<Array<{ id: string; name: string; price: number }>> {
  const costs = await resolveCostBatch(supabase, businessId, outletId)
  const unknownIds = [...costs.entries()].filter(([, c]) => c.source === 'unknown').map(([id]) => id)
  if (!unknownIds.length) return []
  const { data: products } = await allRowsFor(unknownIds, some => supabase.from('pos_products').select('id, name, price').in('id', some).order('id'))
  return (products ?? []).map(p => ({ id: p.id as string, name: (p.name as string) ?? 'Unknown', price: Number(p.price) || 0 }))
}
