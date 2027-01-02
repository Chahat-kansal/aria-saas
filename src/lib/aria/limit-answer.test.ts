import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

// M248 — the day's AI limit is reached. Every answer below is worked out with no model at all: one that is called fails the test.
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, allowed: false, ok: true }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/cost-guard', async o => ({ ...(await o<object>()), checkSpendAllowed: async () => ({ allowed: h.allowed, owner_limit: true, reason: 'You set a limit of US$1.00 a day. Change it in Settings › AI usage.', current_spend_cents: 100, daily_limit_cents: 100 }) }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: () => { throw new Error('a model was called') } } } }))
const { answerFromRecords, daysAsked, topicsOf, withLimitNote } = await import('./limit-answer')
const { admitSpend } = await import('./ask/pipeline/admission')

const NOW = new Date('2027-01-06T01:00:00Z') // Wednesday, midday in Melbourne
const sale = (total_amount: number, created_at: string, status = 'completed') => ({ business_id: 'a', total_amount, created_at, status })
const shift = (id: string, staff_name: string, day: string, from: string, to: string, x: object = {}) => ({ id, staff_member_id: id, staff_name, start_time: `${day}T${from}:00`, end_time: `${day}T${to}:00`, role: 'Barista', break_minutes: 0, ...x })
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); h.allowed = false
  h.db = schemaDb({
    pos_sales: [sale(100, '2027-01-06T00:00:00Z'), sale(50, '2027-01-06T00:30:00Z'), sale(999, '2027-01-06T00:40:00Z', 'draft'), sale(200, '2027-01-05T02:00:00Z'), { ...sale(5000, '2027-01-06T00:00:00Z'), business_id: 'b' }],
    pos_products: [{ business_id: 'a', name: 'Oat Milk', stock_quantity: 2, reorder_point: 6, is_active: true, track_stock: true, track_inventory: null, deleted_at: null }, { business_id: 'a', name: 'Beans', stock_quantity: 40, reorder_point: 10, is_active: true, track_stock: true, track_inventory: null, deleted_at: null }],
    bookings: [{ business_id: 'a', customer_name: 'Jess', booking_date: '2027-01-07', booking_time: '12:30', party_size: 4, status: 'confirmed' }, { business_id: 'a', customer_name: 'Gone', booking_date: '2027-01-07', booking_time: '13:00', status: 'cancelled' }],
    pos_rosters: [{ business_id: 'a', week_start: '2027-01-04', published: true, status: 'published', shifts: [shift('s1', 'Priya', '2027-01-06', '07:00', '15:30'), shift('s2', 'Sam', '2027-01-07', '09:00', '17:00')] }], staff_shifts: [], aria_ai_calls: [], aria_daily_spend: [],
  } as never)
})

describe('what is asked', () => {
  it('the subject and the days', () => {
    expect(topicsOf('how much did we take yesterday?')).toEqual(['sales']); expect(topicsOf('who is on tomorrow')).toEqual(['roster']); expect(topicsOf('any bookings tonight')).toEqual(['bookings']); expect(topicsOf('how much oat milk is left')).toContain('stock')
    expect(topicsOf('write me a poem')).toEqual([])
    const d = (q: string, ahead = false) => { const x = daysAsked(q, '2027-01-06', '2027-01-04', ahead); return x.from + '>' + x.to }
    expect([d('yesterday'), d('last week'), d('this week'), d('this week', true), d('next week'), d('this month'), d('how are we going')]).toEqual(['2027-01-05>2027-01-05', '2026-12-28>2027-01-03', '2027-01-04>2027-01-06', '2027-01-06>2027-01-10', '2027-01-11>2027-01-17', '2027-01-01>2027-01-06', '2027-01-06>2027-01-06'])
  })
})
describe('the answers', () => {
  it('sales: completed only, this shop only', async () => {
    expect(await answerFromRecords('a', 'how are sales today', NOW)).toBe('**Sales today, 6/1:** $150.00 from 2 sales. That is $75.00 a sale.')
    expect(await answerFromRecords('a', 'takings yesterday', NOW)).toContain('$200.00 from 1 sale.')
  })
  it('stock: the item named, or what is low', async () => {
    expect(await answerFromRecords('a', 'how much beans do we have left', NOW)).toContain('- Beans: 40 on hand, reorder at 10')
    const low = await answerFromRecords('a', 'what stock is low', NOW); expect(low).toContain('Oat Milk: 2 on hand'); expect(low).not.toContain('Beans')
  })
  it('roster and bookings, for the day asked', async () => {
    expect(await answerFromRecords('a', 'who is working today', NOW)).toContain('- Priya, 7 am to 3:30 pm, Barista')
    const b = await answerFromRecords('a', 'bookings tomorrow', NOW); expect(b).toContain('- 12:30 pm, Jess, 4 people'); expect(b).not.toContain('Gone')
  })
  it('something else: today, from the records, said as that', async () => {
    const a = await answerFromRecords('a', 'write me a poem', NOW)
    for (const w of ['Here is today, straight from your records.', '$150.00', 'Priya', 'Oat Milk', '**Bookings today, 6/1:** none.']) expect(a).toContain(w)
  })
  it('a record that cannot be read is said; when none can be, there is no answer to give', async () => {
    h.db.fail['bookings:select'] = 'down'; expect(await answerFromRecords('a', 'bookings today and sales', NOW)).toContain('**Bookings** could not be read just now.')
    expect(await answerFromRecords('a', 'bookings today', NOW)).toBeNull()
  })
  it('allergies are never answered', async () => { expect(await answerFromRecords('a', 'is the brownie gluten free', NOW)).toContain('allergen records') })
})
describe('through the real gate', () => {
  it('at the limit the owner gets the figures, labelled, and how to change the limit', async () => {
    const r = await admitSpend('a', 'how are sales today'), b = r!.body as { response: string; blocked_by_cost_guard: boolean }
    expect(r!.status).toBe(200); expect(b.blocked_by_cost_guard).toBe(true)
    expect(b.response).toContain('$150.00'); expect(b.response).toContain('with no AI'); expect(b.response).toContain('(/dashboard/settings/ai-usage)')
  })
  it('with nothing to read it is the message it always was', async () => { expect(withLimitNote(null, 'Limit.')).toBe('Limit.'); expect(((await admitSpend('a'))!.body as { response: string }).response).toMatch(/^You set a limit/) })
  it('under the limit nothing changes', async () => { h.allowed = true; expect(await admitSpend('a', 'sales today')).toBeNull() })
})
