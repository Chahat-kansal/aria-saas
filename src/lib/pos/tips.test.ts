/** POS-2 — tips: off by default, never revenue, counted once in the drawer, and by the person who served. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (...a: unknown[]) => unknown) => (req: Request) => f(req, {}, { supabase: h.db.client, businessId: 'b1', userId: 'u1' }), withErrorCapture: (_n: string, f: unknown) => f }))
import { PATCH as saveOptions } from '@/app/api/pos/till-options/route'
import { PATCH as savePolicies } from '@/app/api/pos/enterprise-policies/route'
import { countTill } from './till-money'
import { readTips, tipOf, tipReport } from './tips'

const patch = async (f: unknown, body: unknown) => (await (f as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }))).json()
beforeEach(() => { h.db = memoryDb({ businesses: [{ id: 'b1', enterprise_policies: { max_discount_pct: 20 } }] }) })

it('is off unless the owner said on, in so many words', () => { expect([null, {}, { tips: {} }, { tips: { on: 'yes' } }, { tips: { on: false } }, { tips: { on: true } }].map(p => readTips(p).on)).toEqual([false, false, false, false, false, true]) })
it('nothing chosen is no tip; cash has no coins under 5c', () => {
  expect([tipOf(null, 50, false), tipOf({ percent: 10 }, 43.21, false), tipOf({ percent: 10 }, 43.21, true), tipOf({ amount: -5 }, 50, false)]).toEqual([0, 4.32, 4.3, 0])
})
it('saving one till page keeps the other\'s choices', async () => {
  await patch(saveOptions, { tips: { on: true, percents: [10] } }); await patch(savePolicies, { max_discount_pct: 30 })
  expect(h.db.tables.businesses[0].enterprise_policies).toEqual({ tips: { on: true, percents: [10] }, max_discount_pct: 30 })
})
describe('the count and the report', () => {
  const s = (id: string, served_by: string | null, payment_method: string, tip_total: number) => ({ id, served_by, payment_method, tip_total, total_amount: 50, created_at: '', status: 'completed', split_cash: 25, split_card: 25 })
  const sales = [s('1', 'Jo', 'cash', 5), s('2', 'Jo', 'card', 4), s('3', 'Kit', 'split', 6), s('4', null, 'card', 1), s('5', 'Kit', 'card', 0)]
  it('cash tips are in the drawer, card tips are not, and neither is takings', () => {
    expect(countTill(100, sales.map(x => (x.id === '3' ? { ...x, cash_tip: 2 } : x)) as never, [])).toMatchObject({ takings: 250, cashTips: 7, tips: 16, expectedCash: 182 })
  })
  it('is by the person who served', () => {
    expect(tipReport(sales, new Map([['3', 2]]))).toEqual({ rows: [{ name: 'Jo', sales: 2, cash: 5, card: 4, total: 9 }, { name: 'Kit', sales: 1, cash: 2, card: 4, total: 6 }, { name: 'No name on the sale', sales: 1, cash: 0, card: 1, total: 1 }], cash: 7, card: 9, total: 16 })
  })
})
