import { describe, it, expect, vi, beforeEach } from 'vitest'
const db = vi.hoisted(() => ({ sales: [] as Array<Record<string, unknown>>, fail: false }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  let from = 0, to = 999
  const q: Record<string, any> = {}
  for (const k of ['select', 'eq', 'gte', 'lte', 'lt', 'gt', 'order', 'in', 'not', 'is', 'limit']) q[k] = () => q
  q.range = (a: number, b: number) => { from = a; to = b; return q }
  q.maybeSingle = async () => ({ data: { timezone: 'Australia/Melbourne' }, error: null })
  q.then = (ok: (v: unknown) => unknown) => ok(t !== 'pos_sales' ? { data: [], error: null } : db.fail && from >= 1000 ? { data: null, error: { message: 'gone' } } : { data: db.sales.slice(from, Math.min(to + 1, from + 1000)), error: null })
  return q
} } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { executePOSTool } from '@/lib/aria-tools'
import { ownerSaid } from './memory/extract'
import { withoutToolNames } from './mind'

describe('MIND-3 Aria counts every sale', () => {
  beforeEach(() => { db.fail = false; db.sales = Array.from({ length: 1650 }, (_, i) => ({ id: 's' + i, total_amount: 10, created_at: i < 700 ? '2026-04-10T02:00:00Z' : i < 1600 ? '2026-05-10T02:00:00Z' : '2026-06-10T02:00:00Z', status: 'completed', payment_method: 'card' })) })
  it('a year by month includes the months after the first thousand sales', async () => {
    const r = await executePOSTool('query_sales', { date_from: '2026-01-01', date_to: '2026-12-24', group_by: 'month' }, 'b') as { rows: Array<{ transactions: number }>; total_transactions: number }
    expect(r.total_transactions).toBe(1650)
    expect(r.rows.map(x => x.transactions)).toEqual([700, 900, 50])
  })
  it('a page that cannot be read is an error, never a smaller total', async () => {
    db.fail = true
    const r = await executePOSTool('get_summary', { period: 'year' }, 'b').catch((e: Error) => ({ error: e.message }))
    expect(JSON.stringify(r)).toMatch(/read failed/)
  })
  it('hours are the shop’s hours', async () => {
    db.sales = [{ id: 'a', total_amount: 5, created_at: '2026-12-21T20:30:00Z' }]
    const r = await executePOSTool('get_hourly_sales', { date_range: 'last_30_days' }, 'b') as { heatmap: Array<{ day: string; hours: Array<{ hour: number; revenue: number }> }> }
    expect(r.heatmap.find(d => d.day === 'Tue')!.hours[7].revenue).toBe(5)
  })
})

describe('MIND-3 Aria remembers what the owner said, not what she said', () => {
  const t = 'Owner: Why is revenue low?\nAria: Your POS payment sync has been broken since 25 August.\nOwner: We are closed on Mondays now. Can you change it?'
  it('her own guess is not a source', () => expect(ownerSaid(t, 'POS payment sync has been broken since 25 August')).toBe(false))
  it('a question is not a statement', () => expect(ownerSaid(t, 'Why is revenue low')).toBe(false))
  it('what the owner stated is', () => expect(ownerSaid(t, 'we are closed on Mondays now')).toBe(true))
  it('no words, no memory', () => { expect(ownerSaid(t, undefined)).toBe(false); expect(ownerSaid(t, 'Mondays')).toBe(false) })
})

it('MIND-3 the name of a look-up never reaches the owner', () => {
  expect(withoutToolNames("Today's $21.00 is one sale (get_summary), and you are closed (Thursday).", ['get_summary', 'query_sales'])).toBe("Today's $21.00 is one sale, and you are closed (Thursday).")
  expect(withoutToolNames('From `query_sales`: 3', ['query_sales'])).toBe('From your records: 3')
})

describe('MIND-4', () => {
  it('a single sale can be opened, newest first', async () => {
    db.sales = [{ id: 'z', sale_number: 'POS-1828', total_amount: 21, status: 'completed', payment_method: 'card', created_at: '2026-12-23T15:19:30Z', customer_id: null }]
    const r = await executePOSTool('get_sales_list', { limit: 1 }, 'b') as { sales: Array<{ sale_number: string; when: string; items: unknown[] }> }
    expect(r.sales[0].sale_number).toBe('POS-1828')
    expect(r.sales[0].when).toContain('2026-12-24') // the shop's day, not London's
  })
})
