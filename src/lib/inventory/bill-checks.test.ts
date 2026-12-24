import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ cards: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
// FEAT-186 — the last details seen are one document per business, so the check works without a new table.
vi.mock('@/lib/inbox/store', () => ({
  loadDoc: async () => { if (missing) throw new Error('down'); return { config: seen, updatedAt: null } },
  mutateDoc: async (_b: string, _t: string, norm: (r: unknown) => unknown, change: (d: unknown) => { doc: unknown }) => { if (missing) throw new Error('down'); seen = JSON.parse(JSON.stringify(change(norm(seen)).doc)); return { doc: seen, result: undefined } },
}))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (p: Record<string, unknown>) => { h.cards.push(p); return 'd' + h.cards.length } }))
import { checkScannedBill, compareSeen, fingerprintFields, matchSupplier, readPayment, type ScannedBill } from './bill-checks'

type Row = Record<string, unknown>
let db: Record<string, Row[]> = {}, missing = false, seen: unknown = null
const sb = { from: (t: string) => {
  let rows = (db[t] ?? []).slice()
  const err = null
  const q: Record<string, unknown> = {
    select: () => q, order: () => q, limit: () => q, range: () => q, not: () => q, gte: () => q, lte: () => q, ilike: () => q, neq: () => q,
    eq: (k: string, v: unknown) => { const [c, p] = k.split('->>'); rows = rows.filter(r => (p ? (r[c] as Row)?.[p] : r[c]) === v); return q },
    in: (k: string, v: unknown[]) => { rows = rows.filter(r => v.includes(r[k])); return q },
    maybeSingle: async () => ({ data: err ? null : rows[0] ?? null, error: err }),
    upsert: async (r: Row) => { if (!err) db[t] = [r]; return { error: err } },
    then: (f: (v: unknown) => void) => f({ data: err ? null : rows, error: err }),
  }
  return q
} } as never
const PAY = { bsb: '063-123', accountNumber: '1234 5678', accountName: 'Riverina Dairy', payId: null }
const bill = (o: Partial<ScannedBill> = {}): ScannedBill => ({ supplierName: 'Riverina Dairy Pty Ltd', invoiceNumber: 'INV-7', invoiceDate: '2026-12-22', total: 200, pricesExGst: true, payment: PAY, lines: [{ description: 'Full cream milk', quantity: 10, unitPrice: 18, productId: 'p1' }], ...o })
beforeEach(() => {
  h.cards.length = 0; missing = false; seen = null; process.env.PAY_SAFE_FINGERPRINT_KEY = 'test-key-test-key-test'
  db = { pos_suppliers: [{ id: 's1', name: 'Riverina Dairy', business_id: 'b' }],
    pos_purchase_orders: [{ id: 'po', order_number: 'PO-1', received_at: '2026-12-21T00:00:00Z', business_id: 'b', supplier_id: 's1', status: 'received' }],
    pos_purchase_order_items: [{ id: 'l', order_id: 'po', product_id: 'p1', product_name: 'Full cream milk', quantity_ordered: 10, quantity_received: 10, unit_cost: 18 }] }
})

describe('GAPS-1 — a scanned bill is checked', () => {
  it('billed 10, received 7 → one card; all there → none', async () => {
    db.pos_purchase_order_items[0].quantity_received = 7
    expect((await checkScannedBill('b', bill({ payment: null }), sb)).dock).toBe('raised'); expect(h.cards).toHaveLength(1)
    h.cards.length = 0; db.pos_purchase_order_items[0].quantity_received = 10
    expect((await checkScannedBill('b', bill({ payment: null }), sb)).dock).toBe('matched'); expect(h.cards).toHaveLength(0)
  })
  it('a price that includes GST is not called a price rise', async () => {
    const lines = [{ description: 'Full cream milk', quantity: 10, unitPrice: 19.8, productId: 'p1' }]
    expect((await checkScannedBill('b', bill({ payment: null, pricesExGst: false, lines }), sb)).dock).toBe('matched')
  })
  it('no delivery to compare with is said, not flagged line by line', async () => {
    db.pos_purchase_orders = []
    const r = await checkScannedBill('b', bill({ payment: null }), sb); expect(r.dock).toBe('no_delivery'); expect(h.cards).toHaveLength(0)
  })
  it('changed bank details raise an urgent card and stay flagged until the owner says yes to those exact details', async () => {
    expect((await checkScannedBill('b', bill(), sb)).bank).toBe('first_seen')
    expect((await checkScannedBill('b', bill({ invoiceNumber: 'INV-8' }), sb)).bank).toBe('unchanged')
    const scam = bill({ invoiceNumber: 'INV-9', payment: { ...PAY, bsb: '999-999', accountNumber: '5550001' } })
    const r = await checkScannedBill('b', scam, sb)
    expect(r.bank).toBe('changed'); expect(r.message).toMatch(/^The bank details are different/)
    expect(h.cards[0]).toMatchObject({ domain: 'money', kind: 'supplier_payment_details_changed' })
    expect(JSON.stringify(h.cards[0])).not.toContain('5550001'); expect(JSON.stringify(seen)).not.toMatch(/063123|12345678/)
    expect((await checkScannedBill('b', { ...scam, invoiceNumber: 'INV-10' }, sb)).bank).toBe('changed')
    db.aria_autopilot_actions = [{ id: 'd1', business_id: 'b', kind: 'supplier_payment_details_changed', status: 'approved', action_data: h.cards[0].payload }]
    expect((await checkScannedBill('b', { ...scam, invoiceNumber: 'INV-11' }, sb)).bank).toBe('unchanged')
    expect((await checkScannedBill('b', bill({ invoiceNumber: 'INV-12', payment: { ...PAY, bsb: '111-111' } }), sb)).bank).toBe('changed')
  })
  it('when the last details cannot be read, or there is no key, it says so and never "the same"', async () => {
    missing = true; const r = await checkScannedBill('b', bill(), sb); expect(r.bank).toBe('failed'); expect(r.warn).toBe(true)
    missing = false; delete process.env.PAY_SAFE_FINGERPRINT_KEY; const k = process.env.ARIA_MASTER_ENCRYPTION_KEY; delete process.env.ARIA_MASTER_ENCRYPTION_KEY
    expect((await checkScannedBill('b', bill(), sb)).bank).toBe('cannot_compare'); if (k) process.env.ARIA_MASTER_ENCRYPTION_KEY = k
  })
  it('two suppliers that both fit is no match', () => {
    expect(matchSupplier('Riverina Dairy P/L', [{ id: '1', name: 'Riverina Dairy' }])).toBe('1')
    expect(matchSupplier('Fresh', [{ id: '1', name: 'Fresh Fruit' }, { id: '2', name: 'Fresh Meat' }])).toBeNull()
  })
  it('formatting is not a change; a missing field proves nothing', () => {
    const f = (d: object) => fingerprintFields(d as never, 'k'.repeat(16))
    expect(compareSeen(f({ bsb: '063 123' }), f(PAY)).status).toBe('unchanged')
    expect(compareSeen(f({ payId: 'a@b.com' }), f(PAY)).status).toBe('unchanged')
    expect(readPayment('x')).toBeNull()
  })
})
