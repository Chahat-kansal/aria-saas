// STEAL-1 P2 — quiet times come from completed sales on the venue's clock; unknown costs stay unknown;
// nothing recent means nothing proposed; approval publishes exactly once.
// MUTATION CHECK (docs/aria/RUN-STEAL-1.md): dropping the MAX_SILENT_DAYS guard goes red.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeRecordingSupabase, has, op, writeOf, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'
import { toAESTHourStart, addDaysYmd } from '@/lib/date-au'
import { findQuietWindows, proposeRewards, typicalMargin, type RewardCandidate } from './reward-calendar'

const h = vi.hoisted(() => ({ from: vi.fn(), decide: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: h.from } }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: h.decide }))
import { askOwnerAbout, loadRewardCalendar, runApprovedRewardWindow } from './reward-calendar-store'

const TZ = 'Australia/Melbourne'
const now = new Date('2026-12-23T02:00:00Z') // Wed 23 Dec, 1pm in Melbourne
/** 8am-4pm, 5 sales an hour; Tuesdays 2-4pm only 1 an hour. */
function trading(end = '2026-12-22', days = 50, step = 5) {
  const out: Array<{ id: string; created_at: string; total_amount: number; tax_amount: number }> = []
  for (let d = 0; d < days; d++) {
    const ymd = addDaysYmd(end, -d)
    const tuesday = new Date(ymd + 'T00:00:00Z').getUTCDay() === 2
    for (let hour = 8; hour < 16; hour++) {
      const n = tuesday && hour >= 14 ? 1 : step
      for (let i = 0; i < n; i++) out.push({ id: ymd + hour + i, created_at: toAESTHourStart(ymd, hour, TZ), total_amount: 11, tax_amount: 1 })
    }
  }
  return out
}
const reward = (o: Partial<RewardCandidate> = {}): RewardCandidate => ({ source: 'reward', id: 'r1', name: 'Free Flat White', description: null, image_url: null, points: 200, cost: 1.5, cost_from: 'from your last delivery', ...o })

describe('findQuietWindows', () => {
  it('finds the slow window on the venue clock', () => {
    const q = findQuietWindows(trading(), TZ, now)
    expect(q.ok && q.windows.map(w => [w.dow, w.start, w.end])).toEqual([[2, 14, 16]])
  })
  it('no recent trading: says when the last sale was, proposes nothing', () => {
    const q = findQuietWindows(trading('2026-08-25'), TZ, now)
    expect(q).toMatchObject({ ok: false })
    expect(!q.ok && q.reason).toContain('25/08/2026')
  })
  it('too few sales, or no sales, proposes nothing', () => {
    expect(findQuietWindows(trading('2026-12-22', 3, 1), TZ, now)).toMatchObject({ ok: false })
    expect(findQuietWindows([], TZ, now)).toMatchObject({ ok: false })
  })
  it('an even week has no quiet window', () => {
    const flat = trading().filter(s => !(s.id.length && new Date(s.id.slice(0, 10) + 'T00:00:00Z').getUTCDay() === 2))
    const q = findQuietWindows(flat, TZ, now)
    expect(q.ok && q.windows).toEqual([])
  })
})

describe('proposeRewards', () => {
  const q = findQuietWindows(trading(), TZ, now)
  const windows = q.ok ? q.windows : []
  it('gives the next date, the real cost, and a break-even it can show its working for', () => {
    const [p] = proposeRewards({ windows, rewards: [reward()], margin: { perSale: 4, sales: 50 }, tz: TZ, now })
    expect(p).toMatchObject({ date: '2026-12-29', when: 'Tuesday 2pm to 4pm', extra_sales_per_10: 4, starts_at: '2026-12-29T03:00:00.000Z', ends_at: '2026-12-29T05:00:00.000Z' })
    expect(p.cost_text).toContain('A$1.50')
  })
  it('unknown cost and unknown margin are said, not filled in', () => {
    const [a] = proposeRewards({ windows, rewards: [reward({ cost: null, cost_from: 'the linked item has no recorded cost' })], margin: { perSale: 4, sales: 50 }, tz: TZ, now })
    expect(a.extra_sales_per_10).toBeNull(); expect(a.cost_text).toContain('unknown'); expect(a.cost_text).not.toMatch(/A\$/)
    const [b] = proposeRewards({ windows, rewards: [reward()], margin: null, tz: TZ, now })
    expect(b.extra_sales_per_10).toBeNull(); expect(b.worth_it_text).toContain('cannot say')
  })
  it('no existing reward: invents none', () => expect(proposeRewards({ windows, rewards: [], margin: null, tz: TZ, now })).toEqual([]))
  it('a margin needs enough fully costed sales', () => {
    const sale = (cost: number | null) => ({ total: 11, tax: 1, items: [{ qty: 2, cost }] })
    expect(typicalMargin(Array.from({ length: 40 }, () => sale(3)))).toEqual({ perSale: 4, sales: 40 })
    expect(typicalMargin([...Array.from({ length: 40 }, () => sale(3)), ...Array.from({ length: 40 }, () => sale(null))])).toBeNull()
  })
})

describe('proposal and approval', () => {
  let calls: Call[]
  const db = (answer: (c: Call) => Result) => { const f = makeRecordingSupabase(answer); calls = f.calls; h.from.mockImplementation(f.client.from) }
  beforeEach(() => { h.decide.mockReset().mockResolvedValue('d1'); vi.useFakeTimers({ now, toFake: ['Date'] }) })
  const venue = (c: Call): Result => {
    const one = c.ops.some(o => o.name === 'maybeSingle')
    if (c.table === 'businesses') return { data: { timezone: TZ }, error: null }
    if (c.table === 'pos_sales') {
      if (one) return { data: { created_at: '2026-08-25T04:25:16Z' }, error: null }
      const after = op(c, 'gt')?.args[1] as string | undefined
      return { data: trading().sort((a, b) => a.id < b.id ? -1 : 1).filter(s => !after || s.id > after).slice(0, 1000), error: null }
    }
    if (c.table === 'loyalty_reward_rules') return { data: [{ id: 'r1', threshold_value: 200, config: { name: 'Free Flat White', product_id: 'p1' } }], error: null }
    if (c.table === 'pos_products') return { data: [{ id: 'p1', cost_price: 1.5, price: 5 }], error: null }
    return { data: one ? null : [], error: null }
  }
  it('proposes from paged sales and saves one pending decision, no step to publish', async () => {
    db(venue)
    const cal = await loadRewardCalendar('b1')
    expect(cal.proposals).toHaveLength(1)
    expect(await askOwnerAbout('b1', cal.proposals[0].key)).toEqual({ id: 'd1', existing: false })
    expect(h.decide.mock.calls[0][0]).toMatchObject({ business_id: 'b1', kind: 'reward_window', domain: 'growth', expires_at: cal.proposals[0].starts_at })
    expect(calls.filter(writeOf)).toEqual([])
    expect(calls.filter(c => c.table === 'pos_sales').every(c => has(c, 'eq', 'status', 'completed') && has(c, 'eq', 'business_id', 'b1'))).toBe(true)
    expect(await askOwnerAbout('b1', 'reward:other:2026-01-01:9')).toBeNull()
  })
  it('a venue that stopped trading in August gets the date and no proposals', async () => {
    db(c => c.table === 'pos_sales' && !c.ops.some(o => o.name === 'maybeSingle') ? { data: [], error: null } : venue(c))
    const cal = await loadRewardCalendar('b1')
    expect(cal.proposals).toEqual([]); expect(cal.nothing).toContain('25/08/2026')
  })
  const row = { id: 'd1', kind: 'reward_window', status: 'approved', action_data: { source: 'reward', source_id: 'r1', reward_name: 'Free Flat White', points: 200, starts_at: '2026-12-29T03:00:00Z', ends_at: '2026-12-29T05:00:00Z' } }
  const approved = (r: unknown, rule: unknown) => db(c => c.ops.some(o => o.name === 'maybeSingle')
    ? { data: c.table === 'aria_autopilot_actions' ? r : rule, error: null } : { data: [], error: null })
  it('publishes the reward\'s own words between the two times, under the decision id', async () => {
    approved(row, { threshold_value: 200, config: { name: 'Free Flat White', description: 'Any size.' } })
    expect(await runApprovedRewardWindow('b1', 'd1')).toMatchObject({ ok: true })
    expect(op(calls.find(c => c.table === 'loyalty_offers')!, 'insert')!.args[0]).toMatchObject({ id: 'd1', business_id: 'b1', title: 'Free Flat White', description: 'Any size.', point_cost: 200, starts_at: '2026-12-29T03:00:00Z', ends_at: '2026-12-29T05:00:00Z' })
  })
  it('publishes nothing when not approved, changed since, or already past', async () => {
    const rule = { threshold_value: 200, config: { name: 'Free Flat White' } }
    approved({ ...row, status: 'pending' }, rule); expect(await runApprovedRewardWindow('b1', 'd1')).toBeNull(); expect(calls.some(writeOf)).toBe(false)
    approved(row, { ...rule, threshold_value: 90 }); expect(await runApprovedRewardWindow('b1', 'd1')).toMatchObject({ ok: false }); expect(calls.some(writeOf)).toBe(false)
    approved(row, rule); expect(await runApprovedRewardWindow('b1', 'd1', new Date('2027-01-01T00:00:00Z'))).toMatchObject({ ok: false }); expect(calls.some(writeOf)).toBe(false)
  })
})
