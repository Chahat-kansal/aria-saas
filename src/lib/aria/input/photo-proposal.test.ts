import { describe, it, expect } from 'vitest'
import { photoProposalKind, matchProduct, buildDeliveryProposal, buildShelfProposal, proposalReply, type ProductRow } from './photo-proposal'
import { isProposeOnly, isPlannableAction } from '@/lib/aria/ask/action-planner'
import { actionMoneyLines, proposalFrom } from '@/lib/aria/action-approval'
import { parseShelfJson } from './shelf-vision'

const P: ProductRow[] = [
  { id: 'p-milk', name: 'Full Cream Milk 2L', barcode: '9300633000017', cost_price: 2.1 },
  { id: 'p-oat', name: 'Oat Milk Barista 1L', sku: 'OAT1', cost_price: 3.4 },
  { id: 'p-bean', name: 'House Blend Coffee Beans 1kg', cost_price: null },
  { id: 'p-cup', name: 'Takeaway Cup 8oz', cost_price: 0.12 },
]

describe('PARITY-3 P1 — which photo turns become proposals', () => {
  it('delivery / docket / invoice words → delivery', () => {
    expect(photoProposalKind('We just got this delivery from Bega')).toBe('delivery')
    expect(photoProposalKind('here is the docket')).toBe('delivery')
    expect(photoProposalKind('Invoice from the supplier, received this morning')).toBe('delivery')
  })
  it('shelf counting words → shelf', () => {
    expect(photoProposalKind('count this shelf')).toBe('shelf')
    expect(photoProposalKind('How many are on the shelf?')).toBe('shelf')
    expect(photoProposalKind('stock count from this photo please')).toBe('shelf')
  })
  it('an ordinary question about a photo stays an ordinary question', () => {
    expect(photoProposalKind('what do you think of this display?')).toBeNull()
    expect(photoProposalKind('What is on this invoice?')).toBeNull()
    expect(photoProposalKind('')).toBeNull()
    expect(photoProposalKind(null)).toBeNull()
  })
})

describe('matching', () => {
  it('barcode wins, then SKU, then a clear name', () => {
    expect(matchProduct({ name: 'whatever', barcode: '9300633000017' }, P).product?.id).toBe('p-milk')
    expect(matchProduct({ name: 'OAT1' }, P).product?.id).toBe('p-oat')
    expect(matchProduct({ name: 'HOUSE BLEND COFFEE BEANS 1KG' }, P).product?.id).toBe('p-bean')
  })
  it('a vague or tied name matches nothing — the owner picks', () => {
    expect(matchProduct({ name: 'Milk' }, P).product).toBeNull()
    expect(matchProduct({ name: 'Croissant' }, P).product).toBeNull()
  })
})

describe('docket → propose-only receipt (never a stock write)', () => {
  const doc = {
    supplier: 'Bega Dairy', date: '2026-12-21', total: 96.5, confidence: 'high' as const,
    line_items: [
      { name: 'Full Cream Milk 2L', quantity: 24, unit_price: 2.35, total: 56.4, barcode: '9300633000017' },
      { name: 'House Blend Coffee Beans 1kg', quantity: 2, unit_price: 18, total: 36 },
      { name: 'Mystery Item', quantity: 3, unit_price: null, total: null },
    ],
  }
  const plan = buildDeliveryProposal(doc, P)!
  it('is a receive_delivery plan the server treats as propose-only and the planner can never produce', () => {
    expect(plan.type).toBe('receive_delivery')
    expect(isProposeOnly(plan)).toBe(true)
    expect(isPlannableAction(plan)).toBe(false)
    const card = proposalFrom({ action: 'fork', planned: plan, propose_only: true })
    expect(card?.proposeOnly).toBe(true)
  })
  it('carries the matched lines, the supplier cost change, and the unmatched line', () => {
    expect(plan.affected_count).toBe(2)
    const changes = plan.payload.price_changes as Array<{ product_id: string; from: number; to: number }>
    expect(changes).toEqual([{ product_id: 'p-milk', product_name: 'Full Cream Milk 2L', from: 2.1, to: 2.35 }])
    expect(plan.preview.join('\n')).toMatch(/Not matched to a product: “Mystery Item”/)
    expect(plan.preview.join('\n')).toMatch(/no cost on file/)
    expect(plan.preview.join('\n')).toMatch(/Nothing has been received/)
  })
  it('money lines: the printed total, never a re-added one; unknown when unreadable', () => {
    expect(actionMoneyLines(plan)).toEqual([{ label: 'Docket total (as printed)', value: '$96.50' }, { label: 'Supplier cost changes', value: '1' }])
    const p2 = buildDeliveryProposal({ ...doc, total: null }, P)!
    expect(actionMoneyLines(p2)[0].value).toMatch(/Not known/)
  })
  it('names a non-outlet cost tier so the owner knows how firm the "from" figure is', () => {
    const withSource = P.map(p => (p.id === 'p-milk' ? { ...p, cost_source: 'catalogue' } : p))
    expect(buildDeliveryProposal(doc, withSource)!.preview.join('\n')).toMatch(/Full Cream Milk 2L \$2\.10 → \$2\.35 \(\+\$0\.25\) — current cost is a catalogue figure/)
  })
  it('an unreadable docket proposes nothing', () => {
    expect(buildDeliveryProposal({ ...doc, line_items: [] }, P)).toBeNull()
    expect(proposalReply('delivery', null, null)).toMatch(/Nothing was proposed/)
  })
})

describe('shelf photo → propose-only count', () => {
  it('compares to the system figure; unknown stays unknown', () => {
    const plan = buildShelfProposal([{ name: 'Oat Milk Barista 1L', count: 7 }, { name: 'Takeaway Cup 8oz', count: 40 }, { name: 'Unknown thing', count: 2 }], P, { 'p-oat': 10 })!
    expect(plan.type).toBe('stock_count')
    expect(isProposeOnly(plan)).toBe(true)
    const text = plan.preview.join('\n')
    expect(text).toMatch(/Oat Milk Barista 1L: counted 7 on the shelf — system says 10 \(difference -3\)/)
    expect(text).toMatch(/Takeaway Cup 8oz: counted 40 on the shelf — system figure unknown/)
    expect(text).toMatch(/Not matched to a product: “Unknown thing”/)
  })
  it('parses the vision JSON defensively', () => {
    expect(parseShelfJson('```json\n{"items":[{"name":"Cup","count":3.4},{"name":"X","count":-1},{"count":2}],"note":""}\n```')).toEqual({ items: [{ name: 'Cup', count: 3, confidence: null }, { name: 'X', count: null, confidence: null }], note: null })
    expect(parseShelfJson('not json')).toBeNull()
  })
})
