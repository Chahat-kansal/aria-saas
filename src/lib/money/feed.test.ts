import { beforeEach, describe, expect, it, vi } from 'vitest'
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ t: {} as Record<string, Row[]>, fail: '', sales: [] as Row[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  let rows = [...(h.t[t] ?? [])]; const q: Row = {}, keep = (f: (r: Row) => boolean) => { rows = rows.filter(f); return q }
  Object.assign(q, { select: () => q, order: () => q, limit: () => q, range: (a: number, b: number) => { rows = rows.slice(a, b + 1); return q }, gte: () => q, lte: () => q, gt: () => q, eq: (k: string, v: unknown) => keep(r => !(k in r) || r[k] === v), in: (k: string, v: unknown[]) => keep(r => v.includes(r[k])), then: (ok: (x: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(h.fail === t ? { data: null, error: { message: 'down' } } : { data: rows, error: null }).then(ok, no) })
  return q
} } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Perth' }))
vi.mock('@/lib/aria/revenue-snapshot', async o => ({ ...(await o<object>()), readMoneySales: async () => h.sales }))
import { loadFeed } from './feed'
const now = new Date('2026-12-18T10:00:00Z'), all = { days: 30, source: null, outlet: null }, B = 'b'
beforeEach(() => {
  h.fail = ''; h.sales = [{ id: '1', total_amount: 10, created_at: '2026-12-18T01:00:00Z', outlet_id: 'A', refund: false }, { id: '2', total_amount: 20, created_at: '2026-12-17T16:30:00Z', outlet_id: 'A', refund: false }, { id: '3', total_amount: 5, created_at: '2026-12-18T01:00:00Z', outlet_id: 'B', refund: false }, { id: '4', total_amount: -4, created_at: '2026-12-18T01:00:00Z', outlet_id: 'A', refund: true }]
  h.t = {
    pos_outlets: [{ id: 'A', name: 'City' }, { id: 'B', name: 'Beach' }], pos_cash_movements: [{ id: 'c', type: 'cash_out', amount: 7, note: 'Milk', created_at: '2026-12-18T01:00:00Z' }, { id: 'd', type: 'cash_drop', amount: 99, note: null, created_at: '2026-12-18T01:00:00Z' }],
    business_expenses: [{ id: 'e', label: 'Rent', amount: 3000 }, { id: 'f', label: 'Plumber', amount: 300, expense_date: '2026-12-10' }, { id: 'g', label: 'Milk Co bill', amount: 80, expense_date: '2026-12-10', supplier_invoice_id: 'x' }],
    supplier_invoices: [{ id: 'x', supplier_name: 'Milk Co', total: 80, invoice_date: '2026-12-10', status: 'paid' }, { id: 'y', supplier_name: 'Unpaid Co', total: 500, invoice_date: '2026-12-11', status: 'pending' }],
    payroll_runs: [{ id: 'p', status: 'approved', notes: 'Marked as paid on 2026-12-15', total_gross_cents: 50000, period_end: '2026-12-13' }, { id: 'q', status: 'approved', notes: null, total_gross_cents: 70000, period_end: '2026-12-13' }],
    bank_transactions: [{ id: 't', amount: 35, direction: 'credit', description: 'EFTPOS', transaction_date: '2026-12-18' }, { id: 'u', amount: -12, direction: null, description: 'Fee', transaction_date: '2026-12-18' }], business_hours: [],
  }
})
describe('M94 money in and out', () => {
  it('each thing once: a bill is not also its expense, a drop is not money out, unpaid is not out', async () => {
    const f = await loadFeed(B, all, now)
    expect(f.recorded).toEqual({ in: 35, out: 4 + 7 + 300 + 80 + 500 }); expect(f.bank).toEqual({ in: 35, out: 12 })
    expect(f.rows.find(r => r.source === 'sales' && r.outlet_id === 'A')).toMatchObject({ date: '2026-12-18', amount: 30, label: '2 sales' }) // 12.30 am in Perth is already the 18th
    expect(f.notes.join(' ')).toContain('1 monthly cost')
  })
  it('by shop: only that shop, and it says what has none', async () => { const f = await loadFeed(B, { ...all, outlet: 'B' }, now); expect(f.recorded).toEqual({ in: 5, out: 0 }); expect(f.no_shop).toBe(6) })
  it('by source', async () => { const f = await loadFeed(B, { ...all, source: 'bank' }, now); expect(f.rows.map(r => r.id).sort()).toEqual(['t', 'u']); expect(f.recorded.in).toBe(0) })
  it('a failed read is an error, not a shorter list', async () => { h.fail = 'bank_transactions'; await expect(loadFeed(B, all, now)).rejects.toThrow('bank_transactions read failed') })
})
