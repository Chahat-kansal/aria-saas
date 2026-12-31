// @vitest-environment jsdom
/**
 * M62 — the register opened, sold on and closed with no signal: the till's real queues against the real routes and a
 * database that remembers. Two tills are two sets of queues on one database.
 * MUTATION CHECKS: docs/aria/RUN-MS-TILL.md.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
const client = { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
vi.mock('@/lib/aria/brain', () => ({ logActivity: async () => {}, ariaObserve: async () => {} }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: (r: Request, c: unknown, b: unknown) => unknown) => (r: Request, c: unknown) => f(r, c, { supabase: client, userId: 'u1', businessId: 'b1' }) }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o1', adjustOutletStock: async () => 3 }))
vi.mock('@/lib/inventory/record-sale-movement', async o => ({ ...(await o<object>()), recordSaleMovements: async () => {} }))
vi.mock('@/lib/pos/kds-fire', () => ({ fireKdsTickets: async () => ({ fired_count: 0, errors: [] }) }))
import { signManagerToken } from './manager-token'
import { createSale } from './create-sale'
import { isOwnClose, lateForRegister } from './register-sync'
import { createRegisterOutbox, registerOps, writeDown, sendNotes, type RegisterOp } from './register-outbox'
import { createUnsavedSales, UNSAVED_PREFIX } from './unsaved-sales'

const T = () => h.db.tables
const sessions = () => T().pos_cash_sessions as Array<Record<string, unknown>>
/** Until nothing is on its way: no sale and no register step being sent, for three looks in a row. */
const wait = async () => {
  for (let calm = 0, n = 0; calm < 3 && n < 1500; n++) {
    await new Promise(r => setTimeout(r, 5))
    let busy = sending > 0
    for (let i = 0; i < localStorage.length; i++) if (/"state":"sending"/.test(localStorage.getItem(localStorage.key(i)!) ?? '')) busy = true
    calm = busy ? 0 : calm + 1
  }
}
let sending = 0

/** One till: its own signal, its own storage. */
function till(name: string) {
  const net = { up: true, loseAnswer: false }, said: string[] = [], sent: string[] = []
  const through = async (label: string, go: () => Promise<Response>) => { sent.push(label); if (!net.up) throw new TypeError('Failed to fetch'); sending++; try { const r = await go(); if (net.loseAnswer) throw new TypeError('Failed to fetch'); return r } finally { sending-- } }
  const call = async (method: 'POST' | 'PATCH', body: unknown) => { const m = await import('@/app/api/pos/sessions/route'); return (m[method] as unknown as (r: Request) => Promise<Response>)(new Request('http://t.test/api/pos/sessions', { method, body: JSON.stringify(body) })) }
  const sale = async (raw: string) => {
    const b = JSON.parse(raw)
    const r = await createSale(client as never, { businessId: 'b1', userId: 'u1', subtotal: b.total_amount, taxAmount: 0, totalAmount: b.total_amount, idempotencyKey: b.idempotency_key, paymentMethod: 'cash', sessionHint: b.session_id, synced: b.queued_at ? { fromOffline: true, queuedAt: b.queued_at } : null, items: b.items } as never)
    if (r.error) return Response.json({ error: r.error }, { status: r.status })
    for (const x of T().pos_sales) x.created_at ??= new Date().toISOString() // the column's own default
    const late = b.queued_at ? await lateForRegister(client as never, 'b1', String(r.sale!.session_id)) : null
    return Response.json({ sale: { ...r.sale, ...(late ? { register_closed: late } : {}) } })
  }
  const sales = createUnsavedSales({ currentBusiness: () => 'b1', send: raw => through('sale', () => sale(raw)), holdBack: raw => reg.holdBack(raw),
    afterSave: async s => { if (s.register_closed) reg.lateSale(s.register_closed as never, s.id) } })
  const reg = createRegisterOutbox({ sales: () => sales, currentBusiness: () => 'b1', say: t => said.push(t), changed: () => {},
    open: b => through('open', () => call('POST', b)), close: b => through('close', () => call('PATCH', b)),
    note: async b => through('note', async () => (await import('@/app/api/pos/audit-log/route')).POST(new Request('http://t.test/x', { method: 'POST', body: JSON.stringify(b) }), undefined as never) as Promise<Response>) })
  let n = 0
  const me = {
    name, net, said, sent, sales, reg,
    sell: (session: string, amount: number) => { const key = `${name}-${++n}`; sales.add(key, JSON.stringify({ idempotency_key: key, session_id: session, total_amount: amount, items: [{ product_id: 'p1', product_name: 'Gin', quantity: 1, unit_price: amount, line_total: amount }] }), { business_id: 'b1', receipt_id: 'r', total: amount, item_count: 1, payment_method: 'cash', customer: null, served_by: null, outlet_id: null, table_label: null, redemption: null }) },
    /** The signal is back: what the browser's own event does. */
    back: async () => { net.up = true; net.loseAnswer = false; sales.retryNow(false); await reg.retry(); await wait(); await reg.retry(); await wait() },
    question: () => reg.waiting().find(o => o.question) as RegisterOp,
  }
  reg.start(); return me
}
const open = async (t: ReturnType<typeof till>, float: number) => { const r = await t.reg.open({ opening_float: float, outlet_id: null }); return r.session?.id ?? String(sessions().at(-1)?.id) }

beforeEach(() => {
  localStorage.clear(); process.env.MANAGER_TOKEN_SECRET = 'test-only'
  h.db = memoryDb({
    businesses: [{ id: 'b1', user_id: 'u1', is_active: true }], user_active_business: [{ user_id: 'u1', business_id: 'b1' }], pos_cash_sessions: [], pos_cash_movements: [], pos_audit_log: [],
    pos_users: [{ id: 'mgr', business_id: 'b1', is_active: true, name: 'Mia', role: 'manager', permissions: {} }, { id: 'junior', business_id: 'b1', is_active: true, name: 'Jo', role: 'cashier', permissions: { can_close_register: false } }],
    pos_products: [{ id: 'p1', business_id: 'b1', name: 'Gin', is_active: true, track_stock: false }],
  }, { pos_sales: [['business_id', 'idempotency_key']] })
})

describe('no signal, one till', () => {
  it('opens, sells and closes; everything arrives once, in order, with the right figures and the real times', async () => {
    const a = till('a'); a.net.up = false
    const s = await open(a, 200); expect(a.reg.now(null)?.id).toBe(s)
    a.sell(s, 30); a.sell(s, 12.5); await wait()
    expect(await a.reg.close({ session_id: s, closing_float: 242.5 })).toMatchObject({ kept: true })
    expect(a.reg.now(null)).toBeNull(); expect(sessions()).toEqual([])
    const closedAt = registerOps().find(o => o.kind === 'close')!.body.closed_at
    a.sent.length = 0; await a.back(); await a.back()
    expect(a.sent).toEqual(['open', 'sale', 'sale', 'close'])
    expect(sessions()).toHaveLength(1)
    expect(sessions()[0]).toMatchObject({ id: s, status: 'closed', opening_float: 200, actual_cash_cents: 24250, expected_cash_cents: 24250, variance_cents: 0, closed_at: closedAt })
    expect(T().pos_sales.map(x => x.session_id)).toEqual([s, s]); expect(registerOps()).toEqual([])
    expect(a.said).toEqual(['The register you closed is saved. The cash matched.'])
  })
  it('the server had it and the answer was lost: still one register, closed once', async () => {
    const a = till('a'); a.net.loseAnswer = true
    const r = await a.reg.open({ opening_float: 100, outlet_id: null }); expect(r.kept).toBe(true); expect(sessions()).toHaveLength(1)
    await a.back(); expect(sessions()).toHaveLength(1); expect(registerOps()).toEqual([])
    a.net.loseAnswer = true; await a.reg.close({ session_id: r.session!.id, closing_float: 90 }); await a.back()
    expect(registerOps()).toEqual([]); expect(sessions()[0]).toMatchObject({ status: 'closed', variance_cents: -1000 })
  })
  it('the close waits for a sale the server refused, and says so', async () => {
    const a = till('a'), s = await open(a, 0); a.net.up = false; a.sell(s, 5); await wait()
    T().pos_products[0].is_active = false
    await a.reg.close({ session_id: s, closing_float: 5 }); await a.back()
    expect(sessions()[0].status).toBe('open'); expect(a.reg.waiting()[0].reason).toContain('1 sale that is not saved yet')
    T().pos_products[0].is_active = true; a.sales.retryNow(true); await wait(); await a.reg.retry()
    expect(sessions()[0]).toMatchObject({ status: 'closed', variance_cents: 0 })
  })
  it('a page loaded again with no signal still knows the register is open', async () => {
    const a = till('a'); a.net.up = false; const s = await open(a, 50)
    expect(till('a2').reg.now(null)?.id).toBe(s)
  })
})

describe('two tills', () => {
  it('both opened one: a question, and the sales wait; same drawer = one register and the other float written down', async () => {
    const a = till('a'), b = till('b'); a.net.up = b.net.up = false
    b.reg.stop(); const sb = await open(b, 150); b.sell(sb, 20); await wait()
    // till A is another device: it opens on the server
    const real = '11111111-1111-4111-8111-111111111111'; sessions().push({ id: real, business_id: 'b1', status: 'open', opened_at: '2026-12-26T08:00:00.000Z', opening_float: 200 })
    b.reg.start(); await b.back()
    expect(sessions()).toHaveLength(1); expect(T().pos_sales ?? []).toEqual([]); expect(b.question().question).toMatchObject({ type: 'open_elsewhere', other: { id: real, opening_float: 200 } })
    await b.reg.answer(b.question().ref, 'join'); await wait(); await b.back()
    expect(T().pos_sales).toMatchObject([{ session_id: real, total_amount: 20 }]); expect(sessions()).toMatchObject([{ id: real, opening_float: 200, status: 'open' }])
    expect(T().pos_audit_log).toMatchObject([{ action: 'register_float_not_used', amount: 150 }]); expect(registerOps()).toEqual([])
    void a
  })
  it('a close made here for a register that turned out to be shared is asked about, not sent', async () => {
    const b = till('b'); b.net.up = false; const sb = await open(b, 150); await b.reg.close({ session_id: sb, closing_float: 170 })
    sessions().push({ id: '11111111-1111-4111-8111-111111111111', business_id: 'b1', status: 'open', opened_at: '2026-12-26T08:00:00.000Z', opening_float: 200 })
    await b.back(); await b.reg.answer(b.question().ref, 'join'); await b.back()
    expect(sessions()[0].status).toBe('open'); expect(b.question().question?.type).toBe('close_joined')
    await b.reg.answer(b.question().ref, 'leave'); await b.back()
    expect(sessions()[0].status).toBe('open'); expect(T().pos_audit_log.map(x => x.action)).toContain('register_count_not_used')
  })
  const closedByA = async () => {
    const b = till('b'), s = await open(b, 100); b.net.up = false; b.sell(s, 40); await wait()
    const { PATCH } = await import('@/app/api/pos/sessions/route')
    await (PATCH as unknown as (r: Request) => Promise<Response>)(new Request('http://t.test/x', { method: 'PATCH', body: JSON.stringify({ session_id: s, closing_float: 100 }) }))
    expect(sessions()[0]).toMatchObject({ status: 'closed', expected_cash_cents: 10000, actual_cash_cents: 10000 })
    return { b, s }
  }
  it('closed on the other one: the first count is never written over; two questions, and "keep" keeps it', async () => {
    const { b, s } = await closedByA(); await b.reg.close({ session_id: s, closing_float: 138 })
    await b.back()
    expect(T().pos_sales).toMatchObject([{ session_id: s }]) // the sale is in, on the register whose drawer has the cash
    expect(sessions()[0]).toMatchObject({ actual_cash_cents: 10000, expected_cash_cents: 10000, variance_cents: 0, total_cash_sales: 0 })
    const q = b.reg.waiting().map(o => o.question?.type).sort(); expect(q).toEqual(['closed_elsewhere', 'late'])
    expect(b.reg.waiting().find(o => o.kind === 'late')!.question).toMatchObject({ sales: 1, late: { counted_cents: 10000, expected_then_cents: 10000, expected_now_cents: 14000 } })
    for (const o of [...b.reg.waiting()]) await b.reg.answer(o.ref, o.kind === 'late' ? 'leave' : 'keep_theirs')
    await b.back(); expect(registerOps()).toEqual([])
    expect(sessions()[0]).toMatchObject({ actual_cash_cents: 10000, expected_cash_cents: 10000 })
    expect(T().pos_audit_log.map(x => x.action).sort()).toEqual(['register_count_not_used', 'register_late_sales_left'])
  })
  it('using the second count needs a manager who may, and keeps the old figures', async () => {
    const { b, s } = await closedByA(); await b.reg.close({ session_id: s, closing_float: 138 }); await b.back()
    const q = b.reg.waiting().find(o => o.kind === 'close')!
    for (const bad of [undefined, 'nonsense', signManagerToken('junior'), signManagerToken('somebody else')]) expect(await b.reg.answer(q.ref, 'use_mine', bad)).toContain('manager')
    expect(sessions()[0].actual_cash_cents).toBe(10000)
    expect(await b.reg.answer(q.ref, 'use_mine', signManagerToken('mgr'))).toBeNull()
    expect(sessions()[0]).toMatchObject({ actual_cash_cents: 13800, expected_cash_cents: 14000, variance_cents: -200, closing_float: 138, total_cash_sales: 40 })
    const kept = T().pos_audit_log.find(x => x.action === 'register_count_replaced')!
    expect(kept).toMatchObject({ manager_approved_by: 'mgr' }); expect((kept.metadata as { before: unknown }).before).toMatchObject({ actual_cash_cents: 10000 }); expect(registerOps()).toEqual([])
  })
  it('two tills closed in the same thousandth of a second are still two closes, unless they counted the same', async () => {
    const s = { id: 's', closed_at: '2026-12-26T06:00:00.123+00:00', actual_cash_cents: 10000 }, at = '2026-12-26T06:00:00.123Z'
    expect(isOwnClose(s, at, { closed_at: at, closing_float: 100 })).toBe(true); expect(isOwnClose(s, at, { closed_at: at, closing_float: 138 })).toBe(false); expect(isOwnClose(s, at, { closing_float: 100 })).toBe(false)
  })
  it('says a register was closed elsewhere when it was, and not when this till opened its own', async () => {
    const a = till('a'), other = { id: 'x', status: 'open', opening_float: 0, opened_at: '', opened_by: null }
    a.reg.now(other); a.net.up = false; await open(a, 5); a.reg.now(null); expect(a.said).toEqual([])
    localStorage.clear(); const b = till('b'); b.reg.now(other); b.reg.now(null); expect(b.said).toEqual(['This register was closed on another till.'])
  })
  it('late sales can be counted in, by a manager', async () => {
    const { b } = await closedByA(); await b.back()
    expect(await b.reg.answer(b.question().ref, 'count_again', signManagerToken('mgr'))).toBeNull()
    expect(sessions()[0]).toMatchObject({ actual_cash_cents: 10000, expected_cash_cents: 14000, variance_cents: -4000 })
  })
})

describe('what is written down', () => {
  it('the drawer: kept on the till, sent once, with who and why; one without a reason is refused', async () => {
    const a = till('a'); a.net.up = false
    writeDown({ business_id: 'b1', entry: 'drawer_opened', reason: 'Change for a customer', pos_user_id: null }); await a.reg.retry(); expect(T().pos_audit_log).toEqual([])
    a.net.loseAnswer = true; a.net.up = true; await a.reg.retry(); await a.back(); await a.back()
    expect(T().pos_audit_log).toMatchObject([{ action: 'drawer_opened', reason_note: 'Change for a customer', performed_by: 'u1' }]); expect(registerOps()).toEqual([])
    const { POST } = await import('@/app/api/pos/audit-log/route')
    const r = await POST(new Request('http://t.test/x', { method: 'POST', body: JSON.stringify({ entry: 'drawer_opened', ref: '22222222-2222-4222-8222-222222222222' }) }), undefined as never) as Response
    expect(r.status).toBe(400)
  })
  it('the close page sends notes and never a register that is waiting for its sales', async () => {
    const a = till('a'); a.net.up = false; const s = await open(a, 10); await a.reg.close({ session_id: s, closing_float: 10 }); writeDown({ business_id: 'b1', entry: 'drawer_opened', reason: 'Counting the cash' })
    const sent: unknown[] = []; await sendNotes('b1', async b => { sent.push(b.entry); return Response.json({ ok: true }) })
    expect(sent).toEqual(['drawer_opened']); expect(registerOps().map(o => o.kind)).toEqual(['open', 'close'])
  })
  it('switching the cashier does not close the register', async () => {
    const a = till('a'), s = await open(a, 10); const { PATCH } = await import('@/app/api/pos/sessions/route')
    await (PATCH as unknown as (r: Request) => Promise<Response>)(new Request('http://t.test/x', { method: 'PATCH', body: JSON.stringify({ session_id: s, cashier_name: 'Ada' }) }))
    expect(sessions()[0].status).toBe('open'); expect(T().pos_audit_log).toMatchObject([{ action: 'cashier_switched', reason_note: 'Ada' }])
  })
  it('an ordinary sale costs nothing extra: no register waiting, no question asked of it', () => {
    const a = till('a'); expect(a.reg.holdBack('not even json')).toBeNull(); expect(Object.keys(localStorage).filter(k => k.startsWith(UNSAVED_PREFIX))).toEqual([])
  })
})
