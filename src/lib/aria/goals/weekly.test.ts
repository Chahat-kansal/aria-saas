import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, week: [] as Array<{ revenue: number; n: number }>, made: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({
  getRevenueForRange: async (_b: string, from: string) => { const w = from === '2027-01-04' ? h.week[0] : h.week[1]; return { revenue: w.revenue, transaction_count: w.n } },
  getRevenueByDay: async () => Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 11, 14 + i)).toISOString().slice(0, 10)).map(date => ({ date, revenue: new Date(date).getUTCDay() === 2 ? 200 : 900, transaction_count: 9, by_hour: {} })),
}))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async (x: Record<string, unknown>) => { h.made.push(x); return 'new' } }))
const { foodCost } = await import('./food-cost')
const { checkLine, ideaFor, judge, weeksFor } = await import('./weekly')
const { checkGoals, readGoalNotes, splitFood, markFood, withFood } = await import('./weekly-run')

const TODAY = '2027-01-11', NOW = new Date('2027-01-11T01:00:00Z') // a Monday
const g = (x = {}) => ({ id: 'g', title: 'Lift takings', metric: 'revenue', target: null, start: '2026-12-21', end: null, typed: null, ...x })
const line = (id: string, qty: number, net: number) => ({ product_id: id, name: id, qty, net })

describe('V14 food cost', () => {
  it('what it cost over what it sold for, biggest cost first', () => {
    const f = foodCost([line('latte', 10, 40), line('cake', 2, 10)], id => (id === 'latte' ? 1 : 2.5))
    expect([f.pct, f.covered, f.items[0].name]).toEqual([30, 1, 'latte'])
  })
  it('no figure when too much of it has no real cost; the reason says how much', () => {
    const f = foodCost([line('latte', 10, 40), line('cake', 2, 30)], id => (id === 'latte' ? 1 : null))
    expect(f.pct).toBeNull(); expect(f.why).toContain('only 57%'); expect(foodCost([], () => 1).pct).toBeNull()
  })
})
describe('the week, and the weeks it is set against', () => {
  it('last Monday to Sunday, and the four whole weeks before the goal began', () => {
    expect(weeksFor('2026-12-23', TODAY)).toEqual({ from: '2027-01-04', to: '2027-01-10', base: [['2026-12-14', '2026-12-20'], ['2026-12-07', '2026-12-13'], ['2026-11-30', '2026-12-06'], ['2026-11-23', '2026-11-29']] })
  })
  it('says what usual is and where it comes from; too few weeks, or nothing measured, is said', () => {
    const c = judge(g(), TODAY, { value: 900, why: null }, [1000, 1000, null, 1100])
    expect([c.better, c.behind, checkLine(g(), c)]).toEqual([false, true, 'Week of 4/1: $900.00. Usual is $1,033.33, from the 3 weeks before you set this goal.'])
    expect(checkLine(g(), judge(g(), TODAY, { value: 900, why: null }, [1000, null, null, null]))).toContain('not enough earlier weeks')
    expect(checkLine(g({ metric: 'labour_pct' }), judge(g({ metric: 'labour_pct' }), TODAY, { value: null, why: 'no labour figure' }, []))).toBe('Week of 4/1: cannot be measured, because no labour figure.')
    expect(judge(g({ start: '2027-01-11' }), TODAY, { value: 900, why: null }, []).why).toContain('Sunday 17/1')
  })
  it('less food cost is better', () => {
    const c = judge(g({ metric: 'food_cost_pct', target: 30 }), TODAY, { value: 33, why: null }, [35, 35])
    expect([c.better, c.behind]).toEqual([true, true]); expect(checkLine({ metric: 'food_cost_pct', target: 30 }, c)).toContain('33.0%, against a target of 30.0%')
  })
  it('the food idea is the item most over the target, and one you said no to is passed over', () => {
    const food = foodCost([line('latte', 10, 40), line('cake', 2, 10), line('pie', 1, 10)], id => ({ latte: 1, cake: 4, pie: 5 })[id] ?? null), goal = g({ metric: 'food_cost_pct', target: 30 }), c = judge(goal, TODAY, { value: food.pct, why: null }, [])
    expect(ideaFor(goal, c, { food }, new Set())?.key).toBe('food:cake'); expect(ideaFor(goal, c, { food }, new Set(['food:cake']))?.key).toBe('food:pie')
    expect(ideaFor(goal, { ...c, behind: false }, { food }, new Set())).toBeNull()
  })
})
describe('once a week, one change at most', () => {
  const row = (id: string, x = {}) => ({ id, business_id: 'a', title: 'Lift takings', target_metric: 'revenue', target_value: 5000, baseline_value: null, period_start: '2026-12-21', period_end: null, created_at: '2026-12-21T00:00:00Z', status: 'active', ...x })
  beforeEach(() => { h.made = []; h.week = [{ revenue: 900, n: 90 }, { revenue: 1000, n: 90 }]; h.db = schemaDb({ aria_goals: [row('g1'), row('g2')], agent_settings: [], aria_autopilot_actions: [] }) })
  it('two goals behind: both checked, one idea; the same week again does nothing', async () => {
    expect(await checkGoals('a', NOW)).toEqual({ checked: 2, raised: 'new' })
    expect(h.made).toHaveLength(1); expect(h.made[0]).toMatchObject({ kind: 'goal_change', title: 'Try one thing on Tuesdays', payload: { key: 'day:2', goal_id: 'g1' } })
    expect(await checkGoals('a', new Date('2027-01-14T01:00:00Z'))).toEqual({ checked: 0, raised: null })
    expect((await readGoalNotes('a')).goals.g1.checks[0]).toMatchObject({ value: 900, usual: 1000 })
  })
  it('one put this week, or a no last month: nothing new', async () => {
    const at = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString()
    h.db.tables.aria_autopilot_actions = [{ id: 'x', business_id: 'a', kind: 'goal_change', status: 'approved', action_data: { key: 'zzz' }, created_at: at(3) }]; expect((await checkGoals('a', NOW)).raised).toBeNull()
    h.db.tables.agent_settings = []; h.db.tables.aria_autopilot_actions = [{ id: 'x', business_id: 'a', kind: 'goal_change', status: 'rejected', action_data: { key: 'day:2' }, created_at: at(200) }]
    expect((await checkGoals('a', NOW)).raised).toBeNull(); expect(h.made).toHaveLength(0)
  })
  it('a food-cost goal is kept as the owner’s own measure with a note, and read back as what it is', async () => {
    expect(splitFood({ title: 'x', target_metric: 'food_cost_pct', target_value: 30 })).toEqual({ food: true, body: { title: 'x', target_metric: 'custom', target_unit: 'pct', target_value: 30 } })
    await markFood('a', 'g1', true); const n = await readGoalNotes('a')
    expect(withFood({ id: 'g1', target_metric: 'custom' }, n).target_metric).toBe('food_cost_pct'); expect(withFood({ id: 'g2', target_metric: 'custom' }, n).target_metric).toBe('custom')
  })
})
