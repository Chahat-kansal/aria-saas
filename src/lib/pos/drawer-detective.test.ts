/** POS-2 — the count is off: exact matches only, with why, and never a person. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (...a: unknown[]) => unknown) => (req: Request) => f(req, {}, { supabase: h.db.client, businessId: 'b1', userId: 'u1' }) }))
import { GET } from '@/app/api/pos/drawer-detective/route'
import { cluesFor, type DrawerMove, type DrawerSale } from './drawer-detective'

let n = 0
const sale = (sale_number: string, payment_method: string, total_amount: number, more: Partial<DrawerSale> = {}): DrawerSale => ({ id: 's' + sale_number, sale_number, payment_method, total_amount, status: 'completed', created_at: `2026-12-23T0${n++ % 9}:00:00Z`, ...more })
const move = (type: string, amount: number, note: string | null = null): DrawerMove => ({ id: 'm' + type + amount, type, amount, note, created_at: '2026-12-23T05:00:00Z' })
const found = (d: number, s: DrawerSale[], m: DrawerMove[] = []) => cluesFor(d, s, m).map(x => x.what + (x.with ? ' + ' + x.with.what : ''))

describe('short', () => {
  it('a cash sale of the exact amount, not a card one or a near one', () => { expect(found(-1250, [sale('1', 'cash', 12.5), sale('2', 'card', 12.5), sale('3', 'cash', 12.55)])).toEqual(['Sale 1']) })
  it('a refund recorded on the card, and cash that was to be put in', () => { expect(found(-2000, [sale('4', 'card', -20, { status: 'refunded' }), sale('5', 'cash', -20, { status: 'refunded' })], [move('cash_in', 20, 'Float top up'), move('cash_out', 20)]).sort()).toEqual(['Cash put in (Float top up)', 'Refund 4']) })
  it('put in when it was taken out is twice the amount', () => { expect(cluesFor(-4000, [], [move('cash_in', 20)])).toMatchObject([{ amountCents: 2000, why: expect.stringContaining('twice') }]) })
  it('counts the tip that was with the cash', () => { expect(found(-1100, [sale('6', 'cash', 10, { tip_total: 1 })])).toEqual(['Sale 6']) })
})
describe('over', () => {
  it('a card sale, to the nearest 5c that cash can be', () => { expect(found(1245, [sale('1', 'card', 12.43), sale('2', 'cash', 12.45)])).toEqual(['Sale 1']) })
  it('a cancelled cash sale, but not a bill nobody paid', () => { expect(found(900, [sale('3', 'cash', 9, { status: 'voided' }), sale('4', 'cash', 9, { status: 'voided', void_reason: 'Not paid: walked out' })])).toEqual(['Sale 3']) })
  it('only the card part of a split bill', () => { expect(found(3000, [sale('5', 'split', 50, { split_cash: 20, split_card: 30 })])).toEqual(['Sale 5']); expect(found(5000, [sale('5', 'split', 50, { split_cash: 20, split_card: 30 })])).toEqual([]) })
  it('gift cards were never cash', () => { expect(found(1500, [sale('6', 'gift_card', 15)])).toEqual([]) })
})
it('two together only when no single entry fits, and not when many pairs do', () => {
  const s = [sale('1', 'cash', 7), sale('2', 'cash', 5)]
  expect(found(-1200, s)).toEqual(['Sale 1 + Sale 2'])
  expect(found(-1200, [...s, sale('3', 'cash', 12)])).toEqual(['Sale 3'])
  expect(found(-1000, Array.from({ length: 6 }, (_, i) => sale('9' + i, 'cash', 5)))).toEqual([])
})
it('says nothing when the count is right', () => { expect(cluesFor(0, [sale('1', 'cash', 0)], [])).toEqual([]) })

describe('through the route', () => {
  const S = '11111111-1111-4111-8111-111111111111'
  const ask = async (q: string) => { const r = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://x/?' + q)); return { status: r.status, body: await r.json() } }
  beforeEach(() => { h.db = memoryDb({ pos_cash_sessions: [{ id: S, business_id: 'b1', opened_at: '2026-12-23T00:00:00Z', closed_at: null, opening_float: 100, actual_cash_cents: null }],
    pos_sales: [{ ...sale('1', 'cash', 12.5), created_at: '2026-12-23T01:00:00Z', business_id: 'b1', session_id: S, served_by: 'Jo Nguyen', pos_user_id: 'jo' }, { ...sale('2', 'card', 30), created_at: '2026-12-23T02:00:00Z', business_id: 'b1', session_id: S, served_by: 'Kit' }], pos_cash_movements: [], pos_sale_payments: [], pos_audit_log: [], gift_card_transactions: [] }) })
  it('measures the difference itself, and nobody is named', async () => {
    const r = await ask(`session=${S}&counted=10000`)
    expect(r.body).toMatchObject({ differenceCents: -1250, more: 0, clues: [{ what: 'Sale 1', amountCents: 1250 }] })
    expect(JSON.stringify(r.body)).not.toMatch(/Jo|Kit|served|user/i)
  })
  it('needs a count, and another shop\'s register is not found', async () => {
    expect((await ask(`session=${S}`)).status).toBe(400)
    h.db.tables.pos_cash_sessions[0].business_id = 'b2'; expect((await ask(`session=${S}&counted=1`)).status).toBe(404)
  })
})
