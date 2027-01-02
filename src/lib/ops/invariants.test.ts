import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

// M146 — each fact is broken on purpose, in a database that answers like the real tables do.
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
const { INVARIANTS, checkShop, readChecks, SLICE } = await import('./invariants')

const A = 'a', NOW = new Date('2027-01-02T16:00:00Z'), ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString()
const sale = (id: string, total: number, x: object = {}) => ({ id, business_id: A, sale_number: id, status: 'completed', total_amount: total, created_at: ago(5), payment_method: 'card', source: null, original_sale_id: null, parent_sale_id: null, ...x })
const clean = () => ({
  pos_sales: [sale('s1', 20), sale('r1', -20, { status: 'refunded', original_sale_id: 's1' })],
  pos_sale_payments: [{ sale_id: 's1', business_id: A, amount: 15, method: 'cash' }, { sale_id: 's1', business_id: A, amount: 5, method: 'card' }],
  pos_cash_sessions: [{ business_id: A, register_id: 'x', status: 'open', opened_at: ago(3) }, { business_id: A, register_id: 'y', status: 'open', opened_at: ago(3) }, { business_id: A, register_id: 'x', status: 'closed', opened_at: ago(30) }],
  pos_customers: [{ id: 'c1', business_id: A, points_balance: 30, deleted_at: null }],
  pos_loyalty_transactions: [{ business_id: A, customer_id: 'c1', points_delta: 50, type: 'earn' }, { business_id: A, customer_id: 'c1', points_delta: -20, type: 'redeem' }],
  pos_gift_cards: [{ business_id: A, balance: 0 }], pos_store_credits: [{ business_id: A, balance: 4 }],
})
const state = async (now = NOW) => Object.fromEntries((await checkShop(A, now)).map(r => [r.key, r.state]))
beforeEach(() => { h.db = schemaDb(clean() as never) })

describe('a shop whose records are right', () => {
  it('holds everywhere, and nothing but its own result is written', async () => {
    expect(await state()).toEqual(Object.fromEntries(INVARIANTS.map(i => [i.key, 'holds'])))
    expect([...new Set(h.db.calls.filter(c => c.op !== 'select').map(c => c.table))]).toEqual(['agent_settings'])
  })
})

describe('each fact, broken', () => {
  it.each([
    ['payments_add_up', (t: ReturnType<typeof clean>) => { t.pos_sale_payments[0].amount = 14 }, '$19.00'],
    ['refund_within_sale', (t: ReturnType<typeof clean>) => { t.pos_sales.push(sale('r2', -0.5, { status: 'refunded', parent_sale_id: 's1', created_at: ago(900) })) }, 'refunded $20.50'],
    ['one_open_register', (t: ReturnType<typeof clean>) => { t.pos_cash_sessions[2].status = 'open' }, '2 registers are open'],
    ['points_add_up', (t: ReturnType<typeof clean>) => { t.pos_loyalty_transactions.pop() }, 'adds up to 50'],
    ['nothing_below_zero', (t: ReturnType<typeof clean>) => { t.pos_gift_cards[0].balance = -5 }, '-$5.00'],
  ])('%s', async (key, spoil, words) => {
    const t = clean(); spoil(t); h.db = schemaDb(t as never)
    const r = await checkShop(A, NOW)
    expect(r.filter(x => x.state !== 'holds').map(x => x.key)).toEqual([key])
    expect(r.find(x => x.key === key)!.examples[0].says).toContain(words)
  })
  it('another shop’s trouble is not this shop’s', async () => {
    h.db.tables.pos_sales.push({ ...sale('z', 9), business_id: 'b' }); h.db.tables.pos_gift_cards.push({ id: 'g', business_id: 'b', balance: -1 })
    expect(Object.values(await state()).every(s => s === 'holds')).toBe(true)
  })
  it('a sale brought in from another till has no payment lines here and is not called wrong', async () => {
    h.db.tables.pos_sales.push(sale('q', 50, { source: 'square' }))
    expect((await state()).payments_add_up).toBe('holds')
  })
})

it('a table that cannot be read is "not known", never a pass, and the other checks still run', async () => {
  h.db.fail['pos_loyalty_transactions:select'] = 'timeout'
  const s = await state()
  expect(s.points_add_up).toBe('unknown'); expect(s.payments_add_up).toBe('holds')
  expect((await readChecks(A)).checks.find(c => c.key === 'points_add_up')).toMatchObject({ state: 'unknown' })
})

it('before the first night every check says so', async () => {
  const r = await readChecks(A)
  expect(r.at).toBeNull(); expect(r.checks.map(c => c.state)).toEqual(INVARIANTS.map(() => 'not_yet'))
})

it('a big shop is read a slice at a time, and an old mistake is reached on a later night', async () => {
  const many = Array.from({ length: SLICE * 2 + 10 }, (_, i) => sale('o' + i, 1, { created_at: ago(100 + i) }))
  h.db = schemaDb({ ...clean(), pos_sales: many, pos_sale_payments: many.slice(0, -1).map(s => ({ sale_id: s.id, business_id: A, amount: 1, method: 'cash' })) } as never)
  const nights = []
  for (let n = 0; n < 4; n++) nights.push((await checkShop(A, NOW)).find(r => r.key === 'payments_add_up')!)
  expect(nights.map(n => n.state)).toEqual(['holds', 'holds', 'broken', 'broken']) // and it stays on the page the night after
  expect(Math.max(...nights.map(n => n.rows))).toBeLessThanOrEqual(SLICE * 2)
  h.db.tables.pos_sale_payments.push({ sale_id: many.at(-1)!.id, business_id: A, amount: 1, method: 'cash' })
  let last = ''
  for (let n = 0; n < 3; n++) last = (await checkShop(A, NOW)).find(r => r.key === 'payments_add_up')!.state
  expect(last).toBe('holds') // put right, looked at again, gone
})

it('one health score: every place that shows it reads it from the one reader', () => {
  const root = path.resolve(__dirname, '../..'), files: string[] = []
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = path.join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n) && !/\.test\./.test(n)) files.push(p) } }
  walk(path.join(root, 'lib')); walk(path.join(root, 'app/api'))
  const uses = files.filter(f => /\bhealthScore\(/.test(readFileSync(f, 'utf8'))).map(f => path.relative(root, f)).sort()
  expect(uses).toEqual(['lib/aria/health-read.ts', 'lib/aria/health-score.ts'])
})
