// MS-WATCH (M129, M130) — what has changed at the till over weeks, and when nothing may be said.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, cards: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (d: Record<string, unknown>) => { h.cards.push(d); h.db.tables.aria_autopilot_actions.push({ id: 'c' + h.cards.length, business_id: d.business_id, kind: d.kind, action_data: d.payload, created_at: new Date(NOW).toISOString() }); return 'c' } }))
import { chance, weeksFacts, type WeekAct, type WeekSale, type WeeksInput } from './till-weeks'
import { readTillWeeks, runTillWeeks } from './till-weeks-run'

const NOW = Date.parse('2027-01-04T02:00:00Z'), DAY = 86_400_000, tz = 'Australia/Melbourne', B = 'b1' // a Monday
/** `n` sales spread over the days [from, to) ago; the first `offs` of them carry a discount by hand. */
const sold = (person: string | null, n: number, from: number, to: number, offs = 0, pct = 10): WeekSale[] => Array.from({ length: n }, (_, i) => ({ id: `${person}-${from}-${i}`, number: String(1000 + i), at: new Date(NOW - (to + (from - to) * (i + .5) / n) * DAY).toISOString(), person, total: 20, off: i < offs ? 4 : 0, pct: i < offs ? pct : 0 }))
const input = (o: Partial<WeeksInput>): WeeksInput => ({ now: NOW, sales: [], acts: [], names: { m: 'Maya', b: 'Ben' }, since: { void: NOW - 200 * DAY, refund: NOW - 200 * DAY, no_sale: NOW - 200 * DAY }, tz, ...o })
const act = (kind: WeekAct['kind'], person: string | null, n: number, from: number, to: number): WeekAct[] => Array.from({ length: n }, (_, i) => ({ kind, at: new Date(NOW - (to + (from - to) * (i + .5) / n) * DAY).toISOString(), person, sale_id: null, number: null, amount: 5, note: null }))

it('the chance is the exact binomial one', () => { expect(chance(3, 1, 0, 1)).toBeCloseTo(1 / 8, 10); expect(chance(0, 1, 5, 1)).toBeCloseTo(1, 10); expect(chance(2, 1, 1, 3)).toBeCloseTo(3 * (1 / 16) * (3 / 4) + 1 / 64, 10) })
describe('a person', () => {
  const base = [...sold('m', 400, 84, 28, 8), ...sold('b', 400, 84, 28, 8), ...sold('b', 200, 28, 0, 4)]
  it('more discounts than their own past and the shop’s: the numbers, both comparisons and the sales behind it', () => {
    const { facts } = weeksFacts(input({ sales: [...base, ...sold('m', 200, 28, 0, 24)] })), f = facts.find(x => x.person === 'm')!
    expect(f.head).toBe('Maya: discounts given by hand, 24 times in 200 sales'); expect(f.recent).toEqual({ times: 24, sales: 200, per100: 12 }); expect(f.own_past).toEqual({ times: 8, sales: 400, per100: 2 }); expect(f.shop_past).toEqual({ times: 16, sales: 800, per100: 2 })
    expect(f.lines).toEqual(['In the last 4 weeks: 12 for every 100 sales, $96.00 in all.', 'In the 8 weeks before: 2 for every 100 sales (8 in 400) for the same person.', 'In the 8 weeks before: 2 for every 100 sales (16 in 800) for the whole shop.'])
    expect(f.behind).toHaveLength(20); expect(f.more).toBe(4); expect(f.behind[0].text).toMatch(/^Sale \d+, \d+ \w+ at .*: \$4\.00 off, \$20\.00 paid$/); expect(f.weeks).toHaveLength(12); expect(facts.some(x => x.person === 'b')).toBe(false)
    expect(JSON.stringify(facts)).not.toMatch(/suspicious|theft|steal|fraud|risk|score/i)
  })
  it('big discounts say it once, not twice', () => { const { facts } = weeksFacts(input({ sales: [...base, ...sold('m', 200, 28, 0, 24, 50)] })); expect(facts.filter(f => f.person === 'm').map(f => f.kind)).toEqual(['big_discount']) })
  it('too few sales, too few times, or a wobble chance could make: nothing is said', () => {
    const few = weeksFacts(input({ sales: [...base, ...sold('m', 60, 28, 0, 30)] })); expect(few.facts.filter(f => f.person)).toEqual([]); expect(few.not_enough[0]).toBe('Too few sales in the last 4 weeks to say anything: Maya (60).')
    expect(weeksFacts(input({ sales: [...base, ...sold('m', 200, 28, 0, 5)] })).facts).toEqual([]); expect(weeksFacts(input({ sales: [...base, ...sold('m', 200, 28, 0, 9)] })).facts).toEqual([])
  })
  it('somebody new is set beside the shop, and it says there is no past of their own', () => { const f = weeksFacts(input({ sales: [...sold('b', 600, 84, 28, 12), ...sold('b', 200, 28, 0, 4), ...sold('m', 200, 28, 0, 24)] })).facts.find(x => x.person === 'm')!; expect(f.own_past).toBeNull(); expect(f.lines[1]).toMatch(/too few earlier sales by the same person to compare with \(0\)/) })
  it('an entry with no person on it counts for the shop and is put on nobody', () => { const { facts } = weeksFacts(input({ sales: [...base, ...sold('m', 200, 28, 0)], acts: [...act('no_sale', null, 4, 84, 28), ...act('no_sale', null, 30, 28, 0)] })); expect(facts.map(f => [f.name, f.kind, f.dollars])).toEqual([['The whole shop', 'no_sale', null]]) })
})
it('before the till wrote it down is not "none": nothing is compared until there is a real past', () => {
  const x = input({ sales: [...sold('m', 400, 84, 28), ...sold('m', 200, 28, 0)], acts: act('void', 'm', 20, 15, 0), since: { void: NOW - 15 * DAY, refund: null, no_sale: null } })
  expect(weeksFacts(x).facts).toEqual([]); expect(weeksFacts(x).not_enough).toEqual(['Not enough earlier sales to compare yet: sales cancelled.'])
})
describe('the reads and the weekly card', () => {
  beforeEach(() => {
    h.cards = []; const rows = [...sold('m', 400, 84, 28, 8), ...sold('m', 200, 28, 0, 24), ...sold('b', 400, 84, 28, 8), ...sold('b', 200, 28, 0, 4)]
    h.db = memoryDb({
      pos_sales: rows.map(s => ({ id: s.id, business_id: B, status: 'completed', is_training: null, sale_number: s.number, created_at: s.at, served_by: s.person === 'm' ? 'Maya' : 'Ben', pos_user_id: s.person === 'm' && s.number!.endsWith('1') ? 'm' : null, total_amount: 20 })),
      pos_sale_items: rows.filter(s => s.off).map(s => ({ id: 'i' + s.id, business_id: B, sale_id: s.id, created_at: s.at, quantity: 2, unit_price: 20, discount_percent: 10 })),
      pos_audit_log: [], pos_users: [{ id: 'm', business_id: B, name: 'Maya', display_name: null }, { id: 'b', business_id: B, name: 'Ben', display_name: null }], aria_autopilot_actions: [],
    })
  })
  it('a discount is found from the line it was taken off, by the PIN or the name on the sale', async () => { const a = await readTillWeeks(h.db.client as never, B, tz, new Date(NOW)); expect(a.facts.find(f => f.person === 'm')!.head).toBe('Maya: discounts given by hand, 24 times in 200 sales'); expect(a.facts.find(f => f.person === 'm')!.dollars).toBe(96) })
  it('two people with one name: a sale with only the name is put on neither', async () => { h.db.tables.pos_users.push({ id: 'm2', business_id: B, name: 'Maya', display_name: null }); expect((await readTillWeeks(h.db.client as never, B, tz, new Date(NOW))).facts.filter(f => f.person)).toEqual([]) })
  it('Mondays only, one card, naming nobody, and not again for the same thing', async () => {
    expect(await runTillWeeks(h.db.client as never, B, tz, new Date(NOW + DAY))).toMatchObject({ skipped: 'not_monday' })
    expect((await runTillWeeks(h.db.client as never, B, tz, new Date(NOW))).decisionId).toBe('c'); expect(JSON.stringify(h.cards)).not.toMatch(/Maya|"m"/); expect(h.cards[0]).toMatchObject({ notify: false, kind: 'till_weeks', priority: 'routine' })
    expect(await runTillWeeks(h.db.client as never, B, tz, new Date(NOW))).toMatchObject({ skipped: 'already_raised' }); expect(h.cards).toHaveLength(1)
  })
})
