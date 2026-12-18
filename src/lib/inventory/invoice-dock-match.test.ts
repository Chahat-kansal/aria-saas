import { describe, it, expect } from 'vitest'
import { matchInvoiceToDock, totalShortDollars, type BillLine, type DockLine } from './invoice-dock-match'

// MB2 P1 — one fixture per class. Mutation: classify against ORDERED instead of RECEIVED → the
// short-delivery tests go red (ordered = billed = 12 in the oat-milk fixture).

const dock: DockLine[] = [
  { poLineId: 'po-oat', productId: 'p-oat', productName: 'Oat Milk 1L x12', qtyOrdered: 12, qtyReceived: 10, unitCost: 19.2 },
  { poLineId: 'po-bean', productId: 'p-bean', productName: 'House Blend 1kg', qtyOrdered: 5, qtyReceived: 5, unitCost: 40 },
  { poLineId: 'po-cup', productId: 'p-cup', productName: 'Cups 8oz', qtyOrdered: 10, qtyReceived: 12, unitCost: 5 },
  { poLineId: 'po-sug', productId: 'p-sug', productName: 'Sugar sticks', qtyOrdered: 4, qtyReceived: null, unitCost: 3 },
]

function bill(over: Partial<BillLine> & { key: string }): BillLine {
  return { description: '', qtyBilled: null, unitPrice: null, ...over }
}

describe('matchInvoiceToDock — MB2 P1', () => {
  it('short: billed 12, received 10 → short 2 units, $ at the billed price, count agrees', () => {
    const [m] = matchInvoiceToDock(
      [bill({ key: 'a', productId: 'p-oat', description: 'Oat milk', qtyBilled: 12, unitPrice: 19.2 })],
      dock,
      [{ productId: 'p-oat', countedAt: '2026-12-15', varianceUnits: 0 }],
    )
    expect(m.status).toBe('short')
    expect(m.shortUnits).toBe(2)
    expect(m.shortDollars).toBe(38.4)
    expect(m.count).toBe('agrees')
    expect(m.reason).toMatch(/count agrees/)
  })

  it('short is measured against RECEIVED, not ORDERED (billed = ordered here)', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'a', productId: 'p-oat', description: 'x', qtyBilled: 12, unitPrice: 19.2 })], dock)
    expect(m.qtyOrdered).toBe(12)
    expect(m.flags).toContain('short')
    expect(m.count).toBe('no_count')
  })

  it('matched: billed = received, price within tolerance', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'b', productId: 'p-bean', description: 'beans', qtyBilled: 5, unitPrice: 40.5 })], dock)
    expect(m.status).toBe('matched')
    expect(m.flags).toEqual([])
  })

  it('over: more received than billed', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'c', productId: 'p-cup', description: 'cups', qtyBilled: 10, unitPrice: 5 })], dock)
    expect(m.status).toBe('over')
  })

  it('price_crept: unit price 6% above the PO', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'b', productId: 'p-bean', description: 'beans', qtyBilled: 5, unitPrice: 42.4 })], dock)
    expect(m.status).toBe('price_crept')
    expect(m.priceDeltaPct).toBe(6)
  })

  it('short AND crept carries both flags; short wins the status', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'a', productId: 'p-oat', description: 'x', qtyBilled: 12, unitPrice: 20.4 })], dock)
    expect(m.status).toBe('short')
    expect(m.flags).toEqual(['short', 'price_crept'])
  })

  it('unmatched: billed item with no PO line', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'd', description: 'Almond milk', qtyBilled: 6, unitPrice: 3 })], dock)
    expect(m.status).toBe('unmatched')
    expect(m.poLineId).toBeNull()
  })

  it('matches by exact normalised name when the bill carries no product id', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'e', description: 'HOUSE BLEND 1KG', qtyBilled: 5, unitPrice: 40 })], dock)
    expect(m.poLineId).toBe('po-bean')
  })

  it('GROUNDING-TEETH: no received qty → unknown, never "matched" via 0', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'f', productId: 'p-sug', description: 's', qtyBilled: 4, unitPrice: 3 })], dock)
    expect(m.status).toBe('unknown')
    expect(m.shortUnits).toBeNull()
    expect(m.shortDollars).toBeNull()
  })

  it('GROUNDING-TEETH: no billed qty → unknown', () => {
    const [m] = matchInvoiceToDock([bill({ key: 'g', productId: 'p-bean', description: 'b', qtyBilled: null, unitPrice: 40 })], dock)
    expect(m.status).toBe('unknown')
  })

  it('GROUNDING-TEETH: short with no billed price → dollars unknown, total unknown', () => {
    const lines = matchInvoiceToDock([bill({ key: 'a', productId: 'p-oat', description: 'x', qtyBilled: 12, unitPrice: null })], dock)
    expect(lines[0].shortUnits).toBe(2)
    expect(lines[0].shortDollars).toBeNull()
    expect(totalShortDollars(lines)).toBeNull()
  })

  it('count disagrees when the next count is off', () => {
    const [m] = matchInvoiceToDock(
      [bill({ key: 'a', productId: 'p-oat', description: 'x', qtyBilled: 12, unitPrice: 19.2 })],
      dock,
      [{ productId: 'p-oat', countedAt: '2026-12-16', varianceUnits: 0 }, { productId: 'p-oat', countedAt: '2026-12-15', varianceUnits: -2 }],
    )
    expect(m.count).toBe('disagrees') // the FIRST count after receipt is used
    expect(m.countVarianceUnits).toBe(-2)
  })

  it('totalShortDollars sums known short lines', () => {
    const lines = matchInvoiceToDock([
      bill({ key: 'a', productId: 'p-oat', description: 'x', qtyBilled: 12, unitPrice: 19.2 }),
      bill({ key: 'b', productId: 'p-bean', description: 'b', qtyBilled: 5, unitPrice: 40 }),
    ], dock)
    expect(totalShortDollars(lines)).toBe(38.4)
  })
})
