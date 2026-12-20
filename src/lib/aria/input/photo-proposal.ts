/**
 * PARITY-3 P1 (E4) — A PHOTO BECOMES A PROPOSAL, NEVER A WRITE.
 *
 *   · a delivery docket / supplier invoice  → a PROPOSED stock receipt + the supplier cost changes it
 *     implies (`receive_delivery`)
 *   · a photo of a shelf                     → a PROPOSED count (`stock_count`)
 *
 * Both action types are PROPOSE-ONLY (action-planner.ts PROPOSE_ONLY_ACTION_TYPES): the approval card
 * offers "Save as plan", a typed or spoken "yes" never executes them, and neither the pending-action
 * lane nor `/api/aria/ask/action` confirm has an executor for them. Nothing here writes stock, cost or
 * price. The reason is the founder's rule: stock and supplier prices change only when the owner does it.
 *
 * Pure: matching and plan-building only. The route (api/aria/ask/photo-proposal) does the I/O.
 *
 * GROUNDING-TEETH: every figure on the card is either printed on the docket, counted in the photo, or
 * read from the product row. A line with no price leaves the docket total "not known"; a product with
 * no cost on file shows "no cost on file", never $0.00.
 */
import type { PlannedAction } from '@/lib/aria/ask/action-planner'
import type { DocumentReadResult } from '@/lib/aria/intelligence/document-vision'

export type PhotoProposalKind = 'delivery' | 'shelf'

const DELIVERY_RE = /\b(deliver(y|ed|ies)?|docket|invoice|tax invoice|goods received|received (this|these|the|our|a)|receive (this|these|it|the)|just (came|arrived)|arrived|order (came|arrived)|supplier (invoice|bill)|packing slip|consignment)\b/i
const SHELF_RE = /\b(count (this|these|the|my|what'?s on)|how many (are|is) (on|in) (the|this|my)? ?(shelf|shelves|fridge|cool ?room|display|rack|bay)|shelf count|stock ?count|stocktake (this|from)|count (the )?(shelf|shelves|fridge|cool ?room|display|rack|bay))\b/i

/**
 * Which proposal a message asks for when it comes with ONE photo. Null = an ordinary question about
 * the photo (it goes to Ask with the image as before). Shelf wins over delivery only when it says so.
 */
export function photoProposalKind(message: string | null | undefined): PhotoProposalKind | null {
  const m = String(message ?? '').trim()
  if (!m) return null
  if (/^\s*(how|what|why|where|when|who)\b/i.test(m) && !SHELF_RE.test(m)) return null
  if (SHELF_RE.test(m)) return 'shelf'
  if (DELIVERY_RE.test(m)) return 'delivery'
  return null
}

export interface ProductRow {
  id: string
  name: string
  sku?: string | null
  barcode?: string | null
  supplier_sku?: string | null
  supplier_barcode?: string | null
  /** The CURRENT cost from the canonical resolver (lib/inventory/resolve-cost.ts); null = unknown. */
  cost_price?: number | string | null
  /** Which resolver tier the cost came from (outlet / last_delivery / purchase_order / catalogue / unknown). */
  cost_source?: string | null
}

const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'x', 'pk', 'pack', 'ctn', 'carton', 'case', 'each', 'ea', 'btl', 'bottle', 'can'])
export function tokens(s: string): string[] {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').split(' ').filter(t => t && !STOP.has(t))
}

function similarity(a: string, b: string): number {
  const A = new Set(tokens(a)), B = new Set(tokens(b))
  if (A.size === 0 || B.size === 0) return 0
  let inter = 0
  for (const t of A) if (B.has(t)) inter++
  return inter / Math.max(A.size, B.size)
}

export interface LineMatch { product: ProductRow | null; how: 'barcode' | 'sku' | 'name' | null; score: number }

/**
 * Match a docket/shelf line to ONE product. Barcode or SKU equality wins; otherwise the best name
 * similarity ≥ 0.6 that is not tied (a tie is ambiguous → no match; the owner picks, Aria doesn't).
 */
export function matchProduct(line: { name: string; barcode?: string | null }, products: ProductRow[]): LineMatch {
  const code = String(line.barcode ?? '').trim()
  if (code) {
    const hit = products.find(p => [p.barcode, p.supplier_barcode, p.sku, p.supplier_sku].some(c => c && String(c).trim() === code))
    if (hit) return { product: hit, how: hit.barcode === code || hit.supplier_barcode === code ? 'barcode' : 'sku', score: 1 }
  }
  const nameCode = String(line.name ?? '').trim()
  const skuHit = products.find(p => [p.sku, p.supplier_sku].some(c => c && String(c).trim().length >= 3 && String(c).trim().toLowerCase() === nameCode.toLowerCase()))
  if (skuHit) return { product: skuHit, how: 'sku', score: 1 }
  let best: ProductRow | null = null, bestScore = 0, tie = false
  for (const p of products) {
    const s = similarity(line.name, p.name)
    if (s > bestScore + 1e-9) { best = p; bestScore = s; tie = false }
    else if (Math.abs(s - bestScore) <= 1e-9 && s > 0) tie = true
  }
  if (!best || bestScore < 0.6 || tie) return { product: null, how: null, score: bestScore }
  return { product: best, how: 'name', score: bestScore }
}

const money = (n: number) => '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

export interface ReceiptLine {
  docket_name: string
  product_id: string | null
  product_name: string | null
  matched_by: LineMatch['how']
  quantity: number | null
  unit_cost: number | null
  current_cost: number | null
  current_cost_source: string | null
}

/** The docket → a propose-only `receive_delivery` plan. Null when the docket has no readable lines. */
export function buildDeliveryProposal(doc: Pick<DocumentReadResult, 'supplier' | 'date' | 'total' | 'line_items' | 'confidence'>, products: ProductRow[]): PlannedAction | null {
  const items = Array.isArray(doc.line_items) ? doc.line_items.filter(l => l && typeof l.name === 'string' && l.name.trim()) : []
  if (items.length === 0) return null
  const lines: ReceiptLine[] = items.map(l => {
    const m = matchProduct({ name: l.name, barcode: l.barcode ?? null }, products)
    return {
      docket_name: l.name.trim().slice(0, 120),
      product_id: m.product?.id ?? null,
      product_name: m.product?.name ?? null,
      matched_by: m.how,
      quantity: num(l.quantity),
      unit_cost: num(l.unit_price),
      current_cost: m.product ? num(m.product.cost_price) : null,
      current_cost_source: m.product?.cost_source ?? null,
    }
  })
  const priceChanges = lines
    .filter(l => l.product_id && l.unit_cost !== null && l.current_cost !== null && Math.abs((l.unit_cost as number) - (l.current_cost as number)) >= 0.005)
    .map(l => ({ product_id: l.product_id as string, product_name: l.product_name as string, from: l.current_cost as number, to: l.unit_cost as number, ...(l.current_cost_source ? { from_source: l.current_cost_source } : {}) }))
  const matched = lines.filter(l => l.product_id)
  const unmatched = lines.filter(l => !l.product_id)

  const preview: string[] = []
  for (const l of lines.slice(0, 25)) {
    const qty = l.quantity === null ? 'qty not readable' : '×' + l.quantity
    const cost = l.unit_cost === null ? 'no price on docket' : money(l.unit_cost) + ' each'
    preview.push(l.product_id
      ? `Receive ${qty} ${l.product_name} (docket: “${l.docket_name}”) — ${cost}`
      : `Not matched to a product: “${l.docket_name}” ${qty} — ${cost}. Pick the product before receiving.`)
  }
  if (lines.length > 25) preview.push(`…and ${lines.length - 25} more line${lines.length - 25 === 1 ? '' : 's'}`)
  for (const c of priceChanges.slice(0, 15)) {
    const src = 'from_source' in c && c.from_source && c.from_source !== 'outlet' ? ` — current cost is a ${String(c.from_source).replace('_', ' ')} figure` : ''
    preview.push(`Supplier cost change: ${c.product_name} ${money(c.from)} → ${money(c.to)} (${c.to > c.from ? '+' : '−'}${money(Math.abs(c.to - c.from))})${src}`)
  }
  const noCost = matched.filter(l => l.unit_cost !== null && l.current_cost === null).length
  if (noCost > 0) preview.push(`${noCost} matched product${noCost === 1 ? ' has' : 's have'} no cost on file — the docket price would be its first.`)
  preview.push('Prices are as printed on the docket; GST treatment was not checked.')
  if (doc.confidence === 'low') preview.push('The photo was hard to read — check every line against the paper docket.')
  preview.push('Nothing has been received and no cost has changed. Saving keeps this as a plan for you to apply.')

  const supplier = typeof doc.supplier === 'string' && doc.supplier.trim() ? doc.supplier.trim().slice(0, 80) : null
  return {
    type: 'receive_delivery',
    title: 'Receive delivery' + (supplier ? ' from ' + supplier : '') + ` — ${matched.length} of ${lines.length} line${lines.length === 1 ? '' : 's'} matched`,
    description: [
      'Proposed stock receipt from a docket photo' + (supplier ? ' (' + supplier + ')' : '') + (doc.date ? ', dated ' + doc.date : '') + '.',
      matched.map(l => `${l.product_name} ×${l.quantity ?? '?'}${l.unit_cost !== null ? ' @ ' + money(l.unit_cost) : ''}`).join('; '),
      priceChanges.length ? 'Cost changes: ' + priceChanges.map(c => `${c.product_name} ${money(c.from)}→${money(c.to)}`).join('; ') : '',
      unmatched.length ? 'Unmatched: ' + unmatched.map(l => l.docket_name).join('; ') : '',
    ].filter(Boolean).join(' ').slice(0, 2000),
    preview,
    affected_count: matched.length,
    payload: { supplier, date: doc.date ?? null, docket_total: num(doc.total), lines, price_changes: priceChanges },
    estimated_impact: '',
    reversible: false,
    risk: unmatched.length > 0 || doc.confidence === 'low' ? 'medium' : 'low',
    requires_confirmation: true,
  }
}

export interface ShelfCount { name: string; count: number | null; confidence?: string | null }

/** A shelf photo's counts → a propose-only `stock_count` plan. `onHand` is the system figure per product id. */
export function buildShelfProposal(counts: ShelfCount[], products: ProductRow[], onHand: Record<string, number>): PlannedAction | null {
  const rows = (Array.isArray(counts) ? counts : []).filter(c => c && typeof c.name === 'string' && c.name.trim())
  if (rows.length === 0) return null
  const lines = rows.map(c => {
    const m = matchProduct({ name: c.name }, products)
    const counted = num(c.count)
    const sys = m.product && Object.prototype.hasOwnProperty.call(onHand, m.product.id) ? onHand[m.product.id] : null
    return { seen_as: c.name.trim().slice(0, 120), product_id: m.product?.id ?? null, product_name: m.product?.name ?? null, counted, on_hand: sys, confidence: c.confidence ?? null }
  })
  const preview: string[] = lines.slice(0, 30).map(l => {
    const counted = l.counted === null ? 'could not count' : String(l.counted)
    if (!l.product_id) return `Not matched to a product: “${l.seen_as}” — counted ${counted}`
    const sys = l.on_hand === null ? 'system figure unknown' : 'system says ' + l.on_hand
    const diff = l.counted !== null && l.on_hand !== null && l.counted !== l.on_hand ? ` (difference ${l.counted - l.on_hand > 0 ? '+' : ''}${l.counted - l.on_hand})` : ''
    return `${l.product_name}: counted ${counted} on the shelf — ${sys}${diff}`
  })
  preview.push('Counted from the photo only — the backroom and anything hidden is not included. Check before saving.')
  preview.push('No stock figure has changed. Saving keeps this count as a plan for you to apply in a stocktake.')
  const matched = lines.filter(l => l.product_id)
  return {
    type: 'stock_count',
    title: `Shelf count from a photo — ${matched.length} of ${lines.length} item${lines.length === 1 ? '' : 's'} matched`,
    description: ('Proposed shelf count from a photo: ' + lines.map(l => `${l.product_name ?? l.seen_as} ${l.counted ?? '?'}`).join('; ')).slice(0, 2000),
    preview,
    affected_count: matched.length,
    payload: { lines },
    estimated_impact: '',
    reversible: false,
    risk: 'medium',
    requires_confirmation: true,
  }
}

/** The one sentence the turn answers with (before the card). */
export function proposalReply(kind: PhotoProposalKind, plan: PlannedAction | null, unreadable: string | null): string {
  if (!plan) {
    return kind === 'delivery'
      ? 'I couldn’t read any lines from that docket' + (unreadable ? ' (' + unreadable + ')' : '') + '. Nothing was proposed — try a flatter, closer photo.'
      : 'I couldn’t count anything I could name in that photo' + (unreadable ? ' (' + unreadable + ')' : '') + '. Nothing was proposed — try a closer photo of one shelf.'
  }
  return kind === 'delivery'
    ? 'Here’s the stock receipt I’d propose from that docket. Nothing is received and no cost changes until you apply it — review each line below.'
    : 'Here’s the count I’d propose from that photo. No stock figure changes until you apply it — check it against the shelf.'
}
