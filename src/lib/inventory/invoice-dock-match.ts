// MB2 INVOICE-VS-DOCK — P1 THREE-WAY MATCH ENGINE.
//
// The supplier's bill checked against what actually arrived: bill line ↔ PO line ↔ received qty
// ↔ the next count after the receipt, per SKU. PURE — reads nothing, writes nothing. The caller
// supplies all four sides; this function only classifies.
//
// Result per bill line: matched | short | over | price_crept | unmatched | unknown.
//
// GROUNDING-TEETH: a missing quantity or price is UNKNOWN, never 0. A bill line with no billed
// qty, or a PO line with no received qty, classifies as 'unknown' with the reason — it never
// "matches" by defaulting both sides to zero, and it never invents a short-delivery dollar figure.
//
// Propose-only: nothing here adjusts stock, cost or money. The output feeds an owner card (P3).
//
// ⚠ WAITING FOR INVOICES: live supplier_invoices = 0 rows (measured 19 Dec 2026) and no supplier
// invoice-line table exists (invoice_line_items belongs to the customer-facing `invoices`). The
// bill side therefore arrives as a parsed input (V6 ARIA-INBOX / M122 OCR will produce it). The
// dock side (PO, received, count) is real data today.

export type LineStatus = 'matched' | 'short' | 'over' | 'price_crept' | 'unmatched' | 'unknown'

/** One line of the supplier's bill, as parsed. Nulls mean "not on the bill / not read". */
export interface BillLine {
  key: string
  productId?: string | null
  description: string
  qtyBilled: number | null
  /** Unit price on the bill, ex-GST dollars. */
  unitPrice: number | null
}

/** One PO line with what the receiving scan recorded against it. */
export interface DockLine {
  poLineId: string
  productId: string | null
  productName: string
  qtyOrdered: number | null
  qtyReceived: number | null
  /** The PO's agreed unit cost, dollars. */
  unitCost: number | null
}

/** The first count of this product after the receipt: counted − expected (units). */
export interface CountEvidence {
  productId: string
  countedAt: string
  varianceUnits: number | null
}

export type CountAgreement = 'agrees' | 'disagrees' | 'no_count'

export interface LineMatch {
  key: string
  description: string
  status: LineStatus
  /** Every condition that holds (a line can be both short and price-crept). */
  flags: Array<'short' | 'over' | 'price_crept'>
  poLineId: string | null
  qtyBilled: number | null
  qtyOrdered: number | null
  qtyReceived: number | null
  /** billed − received, only when both are known. */
  shortUnits: number | null
  /** shortUnits × billed unit price; null (unknown) when the price is not known. */
  shortDollars: number | null
  billedUnitPrice: number | null
  poUnitCost: number | null
  /** (billed − PO cost) / PO cost × 100; null when either is unknown. */
  priceDeltaPct: number | null
  count: CountAgreement
  countVarianceUnits: number | null
  reason: string
}

/** Above this the bill's unit price counts as crept against the PO's agreed cost. */
export const PO_PRICE_TOLERANCE_PCT = 2
/** A post-receipt count within this many units of expected corroborates the receipt. */
export const COUNT_AGREE_TOLERANCE_UNITS = 0.5

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function isNum(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n)
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function findDockLine(bill: BillLine, dock: DockLine[], used: Set<string>): DockLine | null {
  if (bill.productId) {
    const byId = dock.find(d => d.productId === bill.productId && !used.has(d.poLineId))
    if (byId) return byId
  }
  const n = norm(bill.description)
  if (!n) return null
  // Exact normalised name only — a fuzzy guess here would assert a match the data doesn't hold.
  return dock.find(d => norm(d.productName) === n && !used.has(d.poLineId)) ?? null
}

/** Classify every bill line against the dock. Pure. */
export function matchInvoiceToDock(
  billLines: BillLine[],
  dockLines: DockLine[],
  counts: CountEvidence[] = [],
): LineMatch[] {
  const used = new Set<string>()
  const countByProduct = new Map<string, CountEvidence>()
  for (const c of counts) {
    const prev = countByProduct.get(c.productId)
    if (!prev || c.countedAt < prev.countedAt) countByProduct.set(c.productId, c) // the FIRST count after receipt
  }

  return billLines.map((bill): LineMatch => {
    const dock = findDockLine(bill, dockLines, used)
    const base: LineMatch = {
      key: bill.key,
      description: bill.description,
      status: 'unmatched',
      flags: [],
      poLineId: null,
      qtyBilled: isNum(bill.qtyBilled) ? bill.qtyBilled : null,
      qtyOrdered: null,
      qtyReceived: null,
      shortUnits: null,
      shortDollars: null,
      billedUnitPrice: isNum(bill.unitPrice) ? bill.unitPrice : null,
      poUnitCost: null,
      priceDeltaPct: null,
      count: 'no_count',
      countVarianceUnits: null,
      reason: 'No purchase-order line for this item — billed but never ordered, or named differently.',
    }
    if (!dock) return base
    used.add(dock.poLineId)

    const m: LineMatch = {
      ...base,
      poLineId: dock.poLineId,
      qtyOrdered: isNum(dock.qtyOrdered) ? dock.qtyOrdered : null,
      qtyReceived: isNum(dock.qtyReceived) ? dock.qtyReceived : null,
      poUnitCost: isNum(dock.unitCost) && dock.unitCost > 0 ? dock.unitCost : null,
    }

    const ce = dock.productId ? countByProduct.get(dock.productId) : undefined
    if (ce && isNum(ce.varianceUnits)) {
      m.countVarianceUnits = ce.varianceUnits
      m.count = Math.abs(ce.varianceUnits) <= COUNT_AGREE_TOLERANCE_UNITS ? 'agrees' : 'disagrees'
    }

    // Price against the PO's agreed cost (P2 layers contract + 90-day history on top).
    if (m.billedUnitPrice != null && m.poUnitCost != null) {
      m.priceDeltaPct = round2(((m.billedUnitPrice - m.poUnitCost) / m.poUnitCost) * 100)
      if (m.priceDeltaPct > PO_PRICE_TOLERANCE_PCT) m.flags.push('price_crept')
    }

    if (m.qtyBilled == null || m.qtyReceived == null) {
      m.status = 'unknown'
      m.reason = m.qtyBilled == null
        ? 'Billed quantity not read from the bill — cannot check it against the delivery.'
        : 'No received quantity recorded for this PO line — the delivery was not scanned.'
      return m
    }

    // The bill is checked against what was RECEIVED, never against what was ordered.
    const diff = m.qtyBilled - m.qtyReceived
    if (diff > 0) {
      m.flags.unshift('short')
      m.shortUnits = round2(diff)
      m.shortDollars = m.billedUnitPrice != null ? round2(diff * m.billedUnitPrice) : null
    } else if (diff < 0) {
      m.flags.push('over')
    }

    if (m.flags.includes('short')) {
      m.status = 'short'
      m.reason = `Billed ${m.qtyBilled}, received ${m.qtyReceived}` +
        (m.count === 'agrees' ? '; the next count agrees with the receipt.' :
         m.count === 'disagrees' ? `; the next count is off by ${m.countVarianceUnits} — check the receipt too.` :
         '; no count since the delivery to corroborate it.')
    } else if (m.flags.includes('price_crept')) {
      m.status = 'price_crept'
      m.reason = `Unit price ${m.priceDeltaPct}% above the purchase order.`
    } else if (m.flags.includes('over')) {
      m.status = 'over'
      m.reason = `Received ${m.qtyReceived}, billed ${m.qtyBilled} — more arrived than was billed.`
    } else {
      m.status = 'matched'
      m.reason = 'Billed quantity matches what was received.'
    }
    return m
  })
}

/** Total short-delivery dollars across lines. null (unknown) if any short line lacks a price. */
export function totalShortDollars(lines: LineMatch[]): number | null {
  let total = 0
  for (const l of lines) {
    if (!l.flags.includes('short')) continue
    if (l.shortDollars == null) return null
    total += l.shortDollars
  }
  return round2(total)
}
