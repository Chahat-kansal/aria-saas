import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, rules: { tell_owner_late: false } as Record<string, unknown> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/staff/team-rules', () => ({ loadTeamRules: async () => h.rules, saveTeamRules: async (_b: string, p: object) => Object.assign(h.rules, p) }))
vi.mock('@/lib/staff/rostered', async o => ({ ...(await o<object>()), loadTeamDays: async () => ({ shifts: [] }) }))
vi.mock('@/lib/staff/timesheet-check-load', () => ({ loadCheckedDays: async () => ({ sheets: [] }) }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => {} }))
const { offersFrom, usualDay } = await import('./standing-offer')
const { answerOffer, nextOffer } = await import('./standing-offer-load')

const NOW = new Date('2027-01-11T01:00:00Z'), TUE = ['2026-12-15', '2026-12-22', '2026-12-29', '2027-01-05']
const none = { closes: [], orders: [], rosters: [], missed: [], lateOn: false, asked: [], roles: new Set<string>(), prompts: new Set<string>() }
describe('spotting it, by counting', () => {
  it('three different weeks on one weekday; two in one day count once; spread over the week is not a day', () => {
    expect(usualDay(TUE)).toEqual({ day: 2, times: 4 }); expect(usualDay([TUE[0], TUE[0], TUE[0]])).toBeNull()
    expect(usualDay(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-22', '2026-12-29'])).toEqual({ day: 2, times: 3 })
    expect(usualDay([...TUE.slice(0, 3), '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'])).toBeNull()
  })
  it('each of till, stock, team and clock; what already runs is not offered', () => {
    const closes = Array.from({ length: 12 }, (_, i) => '2026-12-' + (10 + i)), s = { ...none, closes, orders: TUE, rosters: TUE.slice(0, 3), missed: ['a', 'b', 'c', 'd', 'e'] }
    expect(offersFrom(s, new Set()).map(o => o.key)).toEqual(['till:close', 'clock:late', 'stock:order', 'team:roster'])
    expect(offersFrom({ ...s, lateOn: true, roles: new Set(['closer', 'buyer']) }, new Set()).map(o => o.key)).toEqual(['team:roster'])
    expect(offersFrom(s, new Set(['till:close']))[0].key).toBe('clock:late')
  })
  it('a question asked on three days, at its weekday or each morning', () => {
    const q = (days: string[]) => offersFrom({ ...none, asked: [{ text: 'How did Friday go', days }] }, new Set())[0]
    expect(q(TUE)).toMatchObject({ saw: 'You have asked “How did Friday go” on 4 different days in the last 5 weeks.', does: { schedule: 'tue_07:00' } })
    expect(q(['2026-12-15', '2026-12-17', '2026-12-19'])).toMatchObject({ does: { schedule: 'daily_07:00' } }); expect(q(TUE.slice(0, 2))).toBeUndefined()
  })
})
describe('offered once', () => {
  beforeEach(() => { h.db = schemaDb({ agent_settings: [], aria_user_tasks: [], pos_cash_sessions: [], pos_rosters: [], aria_conversations: [], pos_purchase_orders: TUE.map((d, i) => ({ id: 'p' + i, business_id: 'a', source: null, created_at: d + 'T02:00:00Z' })) }) })
  it('a no is kept for good', async () => {
    expect((await nextOffer('a', 'owner', NOW))?.key).toBe('stock:order')
    expect((await answerOffer('a', 'owner', 'stock:order', false, NOW)).ok).toBe(true)
    expect(await nextOffer('a', 'owner', NOW)).toBeNull(); expect(h.db.tables.aria_user_tasks).toHaveLength(0)
  })
  it('after an answer the next offer waits a week, and the one refused does not come back', async () => {
    h.db.tables.pos_rosters = TUE.map((d, i) => ({ id: 'r' + i, business_id: 'a', generated_by_agent: false, created_at: d + 'T02:00:00Z' }))
    const first = (await nextOffer('a', 'owner', NOW))!.key; await answerOffer('a', 'owner', first, false, NOW)
    expect(await nextOffer('a', 'owner', new Date(NOW.getTime() + 86_400_000))).toBeNull()
    const next = await nextOffer('a', 'owner', new Date(NOW.getTime() + 8 * 86_400_000)); expect(next).not.toBeNull(); expect(next!.key).not.toBe(first)
  })
  it('a yes sets up the one that exists already, and is not asked again', async () => {
    expect((await answerOffer('a', 'owner', 'stock:order', true, NOW)).ok).toBe(true)
    expect(h.db.tables.aria_user_tasks[0]).toMatchObject({ schedule: 'tue_07:00', task_prompt: '/order', enabled: true }); expect(await nextOffer('a', 'owner', NOW)).toBeNull()
  })
  it('a press for something not offered sets nothing up', async () => { expect(await answerOffer('a', 'owner', 'till:close', true, NOW)).toMatchObject({ ok: false, status: 409 }); expect(h.db.tables.aria_user_tasks).toHaveLength(0) })
  it('an order Aria made herself is not the owner’s habit; a failed read of one part offers nothing from it', async () => {
    h.db.tables.pos_purchase_orders.forEach(p => { p.source = 'agent' }); expect(await nextOffer('a', 'owner', NOW)).toBeNull()
    h.db.fail['pos_purchase_orders:select'] = 'down'; expect(await nextOffer('a', 'owner', NOW)).toBeNull()
  })
})
