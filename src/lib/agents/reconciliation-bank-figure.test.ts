import { describe, it, expect, vi, beforeEach } from 'vitest'

// SCAM-FIX-1 P3 — the reconciliation agent wrote pos_card_total into bank_deposits_total when a Basiq
// connection existed, and 0 when not: a fabricated bank figure. It must now write REAL bank credits
// (bank_transactions) when a feed covers the day, else NULL. Its status must also satisfy
// daily_reconciliations_status_check (pending|reconciled|flagged|reviewed) — 'balanced'/'variance'
// were rejected and the error unread, so days with a cash session were never saved.
// MUTATION CHECKS: (a) put `bank_deposits_total = pos_card_total` back → 'connected feed' red;
// (b) default bank to 0 → 'no feed' red; (c) write 'balanced' again → 'CHECK-valid status' red.

type Row = Record<string, unknown>
const tables: Record<string, Row[]> = {}
const upserts: Array<{ table: string; payload: Row }> = []

function q(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let limitN: number | null = null
  let orderDesc: string | null = null
  const rows = () => {
    let r = (tables[table] ?? []).filter(x => filters.every(f => f(x)))
    if (orderDesc) r = [...r].sort((a, b) => String(b[orderDesc!]).localeCompare(String(a[orderDesc!])))
    return limitN == null ? r : r.slice(0, limitN)
  }
  const o: Record<string, unknown> = {}
  o.select = () => o
  o.eq = (c: string, v: unknown) => { filters.push(r => r[c] === v); return o }
  o.in = (c: string, v: unknown[]) => { filters.push(r => v.includes(r[c])); return o }
  o.gte = (c: string, v: string) => { filters.push(r => String(r[c]) >= v); return o }
  o.lte = (c: string, v: string) => { filters.push(r => String(r[c]) <= v); return o }
  o.is = () => o
  o.order = (c: string, opt?: { ascending?: boolean }) => { if (opt?.ascending === false) orderDesc = c; o.range = () => o; return o }
  o.limit = (n: number) => { limitN = n; return o }
  o.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null })
  o.upsert = (payload: Row) => { upserts.push({ table, payload }); return Promise.resolve({ data: null, error: null }) }
  o.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(res)
  return o
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => q(t) } }))
vi.mock('./base-agent', () => ({
  BaseAgent: class { constructor(_s: unknown) {} async claudeReason() { return 'explanation' } },
}))

import { ReconciliationAgent } from './reconciliation-agent'
import { toAESTStart } from '@/lib/date-au'

const BIZ = 'b1'
const DAY = '2026-12-17'
const at = (h: number) => new Date(Date.parse(toAESTStart(DAY)) + h * 3600_000).toISOString()

async function runDay() {
  upserts.length = 0
  const agent = new ReconciliationAgent({} as never) as unknown as { dailyReconciliation(b: string, d: Date, s: string): Promise<unknown> }
  await agent.dailyReconciliation(BIZ, new Date(Date.parse(toAESTStart(DAY))), DAY)
  return upserts.find(u => u.table === 'daily_reconciliations')!.payload
}

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k]
  tables.pos_sales = [
    { id: 's1', business_id: BIZ, status: 'completed', total_amount: 100, payment_method: 'card', created_at: at(10) },
    { id: 's2', business_id: BIZ, status: 'completed', total_amount: 50, payment_method: 'cash', created_at: at(11) },
  ]
  tables.pos_sale_payments = []
  tables.pos_cash_sessions = [{ business_id: BIZ, variance_cents: -1200, closed_at: at(20) }]
})

describe('reconciliation agent — bank figure', () => {
  it('no bank feed → bank_deposits_total is NULL (unknown), never 0 or the card total', async () => {
    const p = await runDay()
    expect(p.bank_deposits_total).toBeNull()
    expect(p.bank_data_source).toBe('not_available')
  })
  it('connected feed covering the day → real bank credits, not pos_card_total', async () => {
    tables.basiq_connections = [{ id: 'c1', business_id: BIZ, status: 'active' }]
    tables.bank_transactions = [
      { business_id: BIZ, transaction_date: DAY, amount: 37.5, direction: 'credit' },
      { business_id: BIZ, transaction_date: DAY, amount: -20, direction: 'debit' },
      { business_id: BIZ, transaction_date: '2026-12-18', amount: 999, direction: 'credit' },
    ]
    const p = await runDay()
    expect(p.bank_deposits_total).toBe(37.5)
    expect(p.bank_deposits_total).not.toBe(p.pos_card_total)
    expect(p.bank_data_source).toBe('basiq')
  })
  it('connected but the feed has not reached the day → NULL', async () => {
    tables.basiq_connections = [{ id: 'c1', business_id: BIZ, status: 'active' }]
    tables.bank_transactions = [{ business_id: BIZ, transaction_date: '2026-12-10', amount: 5, direction: 'credit' }]
    expect((await runDay()).bank_deposits_total).toBeNull()
  })
  it('status is CHECK-valid; variance is the cash-drawer variance', async () => {
    const p = await runDay()
    expect(['pending', 'reconciled', 'flagged', 'reviewed']).toContain(p.status)
    expect(p.status).toBe('flagged')
    expect(p.variance_amount).toBe(-12)
    tables.pos_cash_sessions = [{ business_id: BIZ, variance_cents: 100, closed_at: at(20) }]
    expect((await runDay()).status).toBe('reconciled')
  })
})
