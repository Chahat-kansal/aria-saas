import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isReceipt } from '@/lib/aria/figure-receipt'
import { matchInvoiceToDock, type DockLine } from './invoice-dock-match'
import { assessPriceCreep } from './invoice-price-creep'
import { buildInvoiceDockCard, type SupplierBill } from './invoice-dock-card'

const created: Array<Record<string, unknown>> = []
vi.mock('@/lib/decisions/createDecision', () => ({
  createDecision: vi.fn(async (p: Record<string, unknown>) => { created.push(p); return 'dec-1' }),
}))

// MB2 P3 — the recipe: "Bidfood billed 12 cases of oat milk; 10 were received and Tuesday's count
// agrees. $38.40 short, and the unit price crept 6% above your contract."
// Mutation: strip the receipts from the builder → the untraced-figure test goes red.

const AT = '2026-12-19T00:00:00.000Z'
const dock: DockLine[] = [
  { poLineId: 'l-oat', productId: 'p-oat', productName: 'Oat milk 1L x12', qtyOrdered: 12, qtyReceived: 10, unitCost: 19.2 },
  { poLineId: 'l-bean', productId: 'p-bean', productName: 'House blend 1kg', qtyOrdered: 5, qtyReceived: 5, unitCost: 40 },
]
const bill: SupplierBill = {
  billKey: 'bidfood:INV-881', supplierId: 's1', supplierName: 'Bidfood', invoiceNumber: 'INV-881', invoiceDate: '2026-12-16',
  lines: [
    { key: 'a', productId: 'p-oat', description: 'Oat milk 1L x12', qtyBilled: 12, unitPrice: 19.2 },
    { key: 'b', productId: 'p-bean', description: 'House blend 1kg', qtyBilled: 5, unitPrice: 42.4 },
  ],
  contractPrices: { 'p-bean': 40 },
}
const ctx = { poId: 'po1', poNumber: 'PO-0042', receivedAt: '2026-12-15T21:00:00Z', poBasis: 'bill' as const }

function card() {
  const lines = matchInvoiceToDock(bill.lines, dock, [{ productId: 'p-oat', countedAt: '2026-12-16', varianceUnits: 0 }])
  const creep = Object.fromEntries(lines.map(l => [l.key, assessPriceCreep({ unitPrice: l.billedUnitPrice, contractPrice: l.key === 'b' ? 40 : null, history: [] })]))
  return buildInvoiceDockCard(bill, lines, creep, ctx, AT)!
}

describe('buildInvoiceDockCard — MB2 P3', () => {
  it('the recipe: $38.40 short, count agrees, 6% over contract', () => {
    const c = card()
    expect(c.title).toBe('Bidfood bill INV-881: $38.40 short, 1 price rise')
    expect(c.amount_cents).toBe(3840)
    expect(c.aria_reason).toMatch(/billed 12 \(bill INV-881\), received 10 \(PO-0042, received 2026-12-15\); \$38\.40 = 2 × \$19\.20 billed; the next count agrees/)
    expect(c.aria_reason).toMatch(/6% vs PO \$40\.00; 6% vs contract/)
  })

  it('every figure shown carries a TRUST-1 receipt (untraced-figure test)', () => {
    const r = card().payload.figure_receipts
    expect(Object.keys(r).sort()).toEqual(['creep:b', 'short:a', 'short_total'])
    for (const v of Object.values(r)) expect(isReceipt(v)).toBe(true)
    expect(r.short_total.kind).toBe('money')
    expect(r['creep:b'].kind).toBe('percent')
  })

  it('the dispute is a DRAFT the owner copies — the card says nothing was sent', () => {
    const c = card()
    expect(c.payload.draft_text).toMatch(/^Hi Bidfood,/)
    expect(c.payload.draft_text).toMatch(/invoiced 12, we received 10 \(\$38\.40\)/)
    expect(c.payload.draft_label).toMatch(/Aria has not sent anything/)
    expect(c.subtitle).toMatch(/Nothing has been sent or changed/)
  })

  it('GROUNDING-TEETH: a short line with no billed price → amount null and said so', () => {
    const b2: SupplierBill = { ...bill, lines: [{ key: 'a', productId: 'p-oat', description: 'Oat milk', qtyBilled: 12, unitPrice: null }] }
    const lines = matchInvoiceToDock(b2.lines, dock)
    const c = buildInvoiceDockCard(b2, lines, {}, ctx, AT)!
    expect(c.amount_cents).toBeNull()
    expect(c.title).toMatch(/1 line short \(amount unknown\)/)
    expect(c.aria_reason).toMatch(/Total short amount unknown/)
    expect(c.payload.figure_receipts.short_total).toBeUndefined()
  })

  it('all lines matched → no card', () => {
    const b3: SupplierBill = { ...bill, lines: [{ key: 'b', productId: 'p-bean', description: 'beans', qtyBilled: 5, unitPrice: 40 }] }
    expect(buildInvoiceDockCard(b3, matchInvoiceToDock(b3.lines, dock), {}, ctx, AT)).toBeNull()
  })

  it('renders: the copyable draft view, and rows in the shape DecisionSheet reads (VERIFICATION STANDARD)', async () => {
    // DecisionSheet.tsx itself cannot be rendered here — the vitest config does not transform JSX —
    // so the draft block lives in a .ts view (rendered for real below) and the rows are checked in
    // the exact shape DecisionSheet reads: first value on the left, the rest joined with ' · '.
    const { DecisionDraft } = await import('@/components/owner-app/decision-draft-view')
    const c = card()
    const html = renderToStaticMarkup(createElement(DecisionDraft, { text: c.payload.draft_text, label: c.payload.draft_label }))
    expect(html).toContain('Copy draft')
    expect(html).toContain('Hi Bidfood,')
    expect(html).toContain('Aria has not sent anything')
    expect(html).not.toMatch(/undefined|\[object Object\]|NaN/)
    const shown = c.payload.rows.map(r => [Object.values(r)[0], Object.values(r).slice(1).join(' · ')])
    expect(shown).toEqual([
      ['Oat milk 1L x12', 'short · billed 12, received 10 · $38.40'],
      ['House blend 1kg', 'price crept · +6% vs PO'],
    ])
  })
})

describe('reviewSupplierBill — MB2 P3 runner (propose only)', () => {
  beforeEach(() => { created.length = 0 })

  function fakeSb(opts: { pending?: boolean }): { sb: SupabaseClient; writes: string[] } {
    const writes: string[] = []
    const tables: Record<string, unknown[]> = {
      aria_autopilot_actions: opts.pending ? [{ id: 'x' }] : [],
      pos_purchase_orders: [{ id: 'po1', order_number: 'PO-0042', received_at: '2026-12-15T21:00:00Z' }],
      pos_purchase_order_items: [
        { id: 'l-oat', product_id: 'p-oat', product_name: 'Oat milk 1L x12', quantity_ordered: 12, quantity_received: 10, unit_cost: '19.20' },
        { id: 'l-bean', product_id: 'p-bean', product_name: 'House blend 1kg', quantity_ordered: 5, quantity_received: 5, unit_cost: '40.00' },
      ],
      pos_stocktakes: [],
      pos_stocktake_items: [],
    }
    const sb = {
      from(t: string) {
        const single = () => Promise.resolve({ data: (tables[t] ?? [])[0] ?? null, error: null })
        const q = {
          select() { return q }, eq() { return q }, gte() { return q }, lte() { return q }, in() { return q }, not() { return q }, order() { return q }, range() { return q }, limit() { return q },
          maybeSingle: single,
          insert() { writes.push(t); return Promise.resolve({ error: null }) },
          update() { writes.push(t); return q }, upsert() { writes.push(t); return q }, delete() { writes.push(t); return q },
          then(res: (v: unknown) => unknown) { return Promise.resolve({ data: tables[t] ?? [], error: null }).then(res) },
        }
        return q
      },
    } as unknown as SupabaseClient
    return { sb, writes }
  }

  it('proposes ONE supply decision through createDecision and writes nothing else', async () => {
    const { reviewSupplierBill } = await import('./invoice-dock-review')
    const { sb, writes } = fakeSb({})
    const r = await reviewSupplierBill(sb, 'b', { ...bill, poId: 'po1' })
    expect(r).toEqual({ proposed: true, decisionId: 'dec-1' })
    expect(writes).toEqual([])
    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({ domain: 'supply', kind: 'invoice_dock_check', amount_cents: 3840 })
  })

  it('does not propose twice for the same bill', async () => {
    const { reviewSupplierBill } = await import('./invoice-dock-review')
    const { sb } = fakeSb({ pending: true })
    const r = await reviewSupplierBill(sb, 'b', { ...bill, poId: 'po1' })
    expect(r.skipped).toBe('already_pending')
    expect(created).toHaveLength(0)
  })
})
