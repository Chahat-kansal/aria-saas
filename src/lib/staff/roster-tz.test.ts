import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * FIX-ROSTER-TZ — the roster cost preview prices a shift on the VENUE's clock.
 *
 * staff_shifts.start_time is timestamptz, so a shift arrives as a UTC instant. Before this fix the
 * roster path (hydrateShiftCosts, priceShift, penaltyFor, rankCover, summariseRoster) read that instant
 * on the UTC clock: a casual 7 am–3 pm SUNDAY Melbourne shift (2026-12-19T20:00Z) was costed as a
 * SATURDAY — $334.62 instead of $360.36. Payroll (applyPenaltyRates) already passed the zone.
 *
 * These tests run under TZ=UTC and TZ=Australia/Perth (see RUN-FIX-ROSTER-TZ.md) — the answer must
 * not depend on the server's zone.
 *
 * MUTATION CHECKS (each turns this file red): drop `timezone` from priceShift's priceShiftPay call; read
 * penaltyFor's day from startIso.slice(0, 10); use s.start_time.slice for PricedShift.date/start_hhmm;
 * use s.start_time.slice in rankCover; bucket summariseRoster by s.start_time.slice; drop the
 * `timezone` branch in resolveHourlyRateCents.
 */

const rates: Array<Record<string, unknown>> = []
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => {
    const q: Record<string, unknown> = {}
    for (const m of ['from', 'select', 'eq', 'lte', 'or']) q[m] = () => q
    q.order = async () => ({ data: rates, error: null })
    q.maybeSingle = async () => ({ data: null, error: null })
    return q
  },
}))

// hydrateShiftCosts / loadRosterPriceInputs read businesses + staff_members + forecast through supabaseAdmin
// and the zone through the canonical resolver — both mocked here so the zone's path is proven end to end.
const adminRows: Record<string, unknown> = {
  businesses: { industry: 'cafe', business_state: 'VIC' },
  staff_members: [{ id: 'ann', employment_type: 'casual' }],
}
vi.mock('@/lib/supabase-admin', () => {
  const chain = (table: string): Record<string, unknown> => {
    const rows = adminRows[table] ?? []
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'gte', 'lt', 'lte', 'or', 'not', 'limit', 'order', 'range']) q[m] = () => q
    q.maybeSingle = async () => ({ data: Array.isArray(rows) ? rows[0] ?? null : rows, error: null })
    q.then = (res: (v: unknown) => unknown) => res({ data: Array.isArray(rows) ? rows : [rows], error: null })
    return q
  }
  return { supabaseAdmin: { from: (t: string) => chain(t) } }
})
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))

import { priceShiftPay } from './award-pay'
import { awardContextFor, hydrateShiftCosts, loadAwardContext, penaltyFor, summariseRoster, type ShiftEntry } from './roster'
import { loadRosterPriceInputs } from './roster-price-load'
import { priceShift, priceRoster, type DraftShift } from './roster-price'
import { rankCover } from './roster-cover'
import { resolveHourlyRateCents } from './pay-rates'

const MEL = 'Australia/Melbourne'
const PER = 'Australia/Perth'
// Sunday 20 Dec 2026, 07:00–15:00 Melbourne (AEDT, UTC+11) — stored as UTC instants.
const SUN_MEL: DraftShift = {
  id: 's1', staff_member_id: 'ann', staff_name: 'Ann', break_minutes: 0, role: 'Barista',
  start_time: '2026-12-19T20:00:00.000Z', end_time: '2026-12-20T04:00:00.000Z',
}
const CASUAL = 'casual'
const RATE = 3110

describe('FIX-ROSTER-TZ — priceShift on the venue clock', () => {
  it('the BRAIN-2B example: casual 7am–3pm Sunday Melbourne is priced as Sunday ($360.36), not Saturday ($334.62)', () => {
    const ctx = awardContextFor('cafe', 'VIC', MEL)
    const p = priceShift(SUN_MEL, RATE, ctx, CASUAL)
    expect(p.day_type).toBe('sunday')
    expect(p.cost_cents).toBe(36036)
    expect(p.date).toBe('2026-12-20')
    expect(p.start_hhmm).toBe('07:00')
    expect(p.end_hhmm).toBe('15:00')
    // No zone given = the timestamp's own clock (the old reading) — recorded, so the delta is visible.
    const utc = priceShift(SUN_MEL, RATE, awardContextFor('cafe', 'VIC'), CASUAL)
    expect(utc.cost_cents).toBe(33462)
    expect(utc.day_type).toBe('saturday')
  })

  it('the zoned instant costs exactly what the same shift written as venue wall-clock costs (payroll\'s engine)', () => {
    const ctx = awardContextFor('cafe', 'VIC', MEL)
    const wall = priceShiftPay({ start: '2026-12-20T07:00', end: '2026-12-20T15:00', rateCents: RATE, employmentType: CASUAL, awards: ctx.awards, state: ctx.state })
    expect(priceShift(SUN_MEL, RATE, ctx, CASUAL).cost_cents).toBe(wall.cents)
  })

  it('Perth (UTC+8): a 7am Sunday shift (Sat 23:00Z) is a Sunday; a 7am Monday shift (Sun 23:00Z) is a weekday', () => {
    const ctx = awardContextFor('cafe', 'WA', PER)
    const sun = priceShift({ ...SUN_MEL, start_time: '2026-12-19T23:00:00Z', end_time: '2026-12-20T07:00:00Z' }, RATE, ctx, CASUAL)
    expect(sun.day_type).toBe('sunday')
    expect(sun.date).toBe('2026-12-20')
    expect(sun.start_hhmm).toBe('07:00')
    const mon = priceShift({ ...SUN_MEL, start_time: '2027-01-03T23:00:00Z', end_time: '2027-01-04T07:00:00Z' }, RATE, ctx, CASUAL)
    expect(mon.day_type).toBe('weekday')
    expect(mon.date).toBe('2027-01-04')
    expect(mon.cost_cents!).toBeLessThan(sun.cost_cents!)
  })

  it('never below the award: a zoned Sunday shift at a too-low stored rate still costs the award floor', () => {
    const ctx = awardContextFor('cafe', 'VIC', MEL)
    const low = priceShift(SUN_MEL, 1500, ctx, CASUAL)
    const floor = priceShiftPay({ start: '2026-12-20T07:00', end: '2026-12-20T15:00', rateCents: 1, employmentType: CASUAL, awards: ctx.awards, state: ctx.state })
    expect(low.cost_cents).toBe(floor.cents)
    // The casual Sunday floor: $25.74 × 175% × 8 h = $360.36 (the same figure the BRAIN-2B example lands on).
    expect(low.cost_cents).toBe(36036)
  })

  it('naive local strings are unchanged by a zone (the stored-roster / test-fixture contract)', () => {
    const ctx = awardContextFor('cafe', 'VIC', MEL)
    const naive = priceShift({ ...SUN_MEL, start_time: '2026-12-20T07:00:00', end_time: '2026-12-20T15:00:00' }, RATE, ctx, CASUAL)
    expect(naive.date).toBe('2026-12-20')
    expect(naive.cost_cents).toBe(36036)
  })

  it('priceRoster groups the day by the venue date, so the forecast for that date lines up', () => {
    const ctx = awardContextFor('cafe', 'VIC', MEL)
    const r = priceRoster([SUN_MEL], [{ forecast_date: '2026-12-20', hour_of_day: 9, adjusted_predicted_revenue: 1000, optimal_labour_cost: 300 }], { s1: RATE }, [], ctx, { ann: CASUAL })
    expect(r.days.map(d => d.date)).toEqual(['2026-12-20'])
    expect(r.days[0].forecast_sales).toBe(1000)
    expect(r.days[0].cost_cents).toBe(36036)
  })
})

describe('FIX-ROSTER-TZ — penaltyFor (legacy day label)', () => {
  it('reads the venue day when the context carries the zone', () => {
    expect(penaltyFor(SUN_MEL.start_time, awardContextFor('cafe', 'VIC', MEL)).day_type).toBe('sunday')
    expect(penaltyFor('2026-12-19T23:00:00Z', awardContextFor('cafe', 'WA', PER)).day_type).toBe('sunday')
    expect(penaltyFor(SUN_MEL.start_time, awardContextFor('cafe', 'VIC')).day_type).toBe('saturday') // no zone: unchanged
  })
})

describe('FIX-ROSTER-TZ — rankCover and summariseRoster on the venue clock', () => {
  it('rankCover matches leave on the venue date and shows venue times', () => {
    const ctx = awardContextFor('cafe', 'VIC', MEL)
    const needs = rankCover([SUN_MEL], [{ staff_id: 'ann', start_date: '2026-12-20', end_date: '2026-12-20', leave_type: 'sick', status: 'approved' }],
      [{ id: 'ann', name: 'Ann', skills: [] }, { id: 'ben', name: 'Ben', skills: ['Barista'] }], [], { 'ben|s1': RATE }, {}, ctx, { ben: CASUAL })
    expect(needs).toHaveLength(1)
    expect(needs[0].date).toBe('2026-12-20')
    expect(needs[0].start_hhmm).toBe('07:00')
    expect(needs[0].end_hhmm).toBe('15:00')
    expect(needs[0].candidates[0].cost_cents).toBe(36036)
  })

  it('summariseRoster buckets by the venue date and labels conflicts in venue time', () => {
    const base = { staff_member_id: 'ann', staff_name: 'Ann', staff_color: '', outlet_id: null, area_id: null, area_name: null, role: null, break_minutes: 0, hours: 8, cost_cents: 36036, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' as const }
    const shifts: ShiftEntry[] = [
      { ...base, id: 'a', start_time: SUN_MEL.start_time, end_time: SUN_MEL.end_time },
      { ...base, id: 'b', start_time: '2026-12-20T03:00:00.000Z', end_time: '2026-12-20T06:00:00.000Z' }, // 14:00–17:00 Sunday
    ]
    const s = summariseRoster(shifts, { timezone: MEL })
    expect(Object.keys(s.by_day)).toEqual(['2026-12-20'])
    expect(s.conflicts[0].shift1).toBe('07:00–15:00 2026-12-20')
    expect(Object.keys(summariseRoster(shifts).by_day).sort()).toEqual(['2026-12-19', '2026-12-20']) // no zone: unchanged
  })
})

describe('FIX-ROSTER-TZ — resolveHourlyRateCents picks the rate on file by the venue day', () => {
  beforeEach(() => {
    rates.length = 0
    rates.push(
      { rate_type: 'weekend', hourly_rate_cents: 4000, applies_to_days: null },
      { rate_type: 'weekday', hourly_rate_cents: 3000, applies_to_days: null },
    )
  })
  it('7am Monday Melbourne (Sunday 20:00Z) picks the WEEKDAY rate when the zone is passed', async () => {
    const at = new Date('2027-01-03T20:00:00Z')
    expect(await resolveHourlyRateCents('b', 's', at, '07:00', MEL)).toBe(3000)
  })
  it('7am Sunday Perth (Saturday 23:00Z) picks the WEEKEND rate when the zone is passed', async () => {
    expect(await resolveHourlyRateCents('b', 's', new Date('2026-12-19T23:00:00Z'), '07:00', PER)).toBe(4000)
  })
})

describe('FIX-ROSTER-TZ — the loaders carry the venue zone (the saved-roster and preview paths)', () => {
  beforeEach(() => { rates.length = 0; rates.push({ rate_type: 'default', hourly_rate_cents: RATE, applies_to_days: null }); adminRows.staff_pay_rates = [{ staff_member_id: 'ann', effective_from: '2026-01-01', effective_until: null, rate_type: 'default', hourly_rate_cents: RATE, applies_to_days: null }] /* TEAM-7: the preview reads everyone's rates at once, through the same client as its other reads */ })
  it('loadAwardContext reads the zone from the canonical resolver', async () => {
    expect((await loadAwardContext('b')).timezone).toBe(MEL)
  })
  it('hydrateShiftCosts (save / AI draft) costs the Sunday Melbourne shift as Sunday: $360.36', async () => {
    const [e] = await hydrateShiftCosts([{
      id: 's1', staff_member_id: 'ann', staff_name: 'Ann', staff_color: '', outlet_id: null, area_id: null, area_name: null, role: null,
      start_time: SUN_MEL.start_time, end_time: SUN_MEL.end_time, break_minutes: 0, hours: 8, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled',
    }], 'b')
    expect(e.cost_cents).toBe(36036)
  })
  it('loadRosterPriceInputs (the cost preview) builds its context with the venue zone', async () => {
    const inputs = await loadRosterPriceInputs('b', [SUN_MEL], '2026-12-18')
    expect(inputs.ctx.timezone).toBe(MEL)
    expect(priceShift(SUN_MEL, inputs.rates.s1, inputs.ctx, inputs.employment.ann ?? null).cost_cents).toBe(36036)
  })
})

// ROSTER-ONE — the stored shape is naive venue time. `new Date('2026-12-19T14:00:00')` on a UTC server is
// 1 am Sunday in Melbourne, so a Saturday shift was looked up at the SUNDAY rate on file.
// MUTATION CHECK: put `new Date(s.start_time)` back in hydrateShiftCosts and this goes red (under TZ=UTC).
describe('ROSTER-ONE — a naive Saturday afternoon shift uses Saturday\'s rate on file', () => {
  it('Melbourne, 2 pm Saturday', async () => {
    rates.length = 0
    rates.push(
      { rate_type: 'weekend', hourly_rate_cents: 9000, applies_to_days: [0], effective_from: '2026-01-01' },
      { rate_type: 'weekend', hourly_rate_cents: 5000, applies_to_days: [6], effective_from: '2026-01-01' },
    )
    const shift = {
      id: 'n1', staff_member_id: 'ann', staff_name: 'Ann', staff_color: '#fff', outlet_id: null, area_id: null, area_name: null, role: null,
      start_time: '2026-12-19T14:00:00', end_time: '2026-12-19T17:00:00', break_minutes: 0, hours: 3, notes: null,
      ai_generated: true, confirmed_by_staff: false, status: 'scheduled' as const,
    }
    const [priced] = await hydrateShiftCosts([shift], 'b1')
    rates.length = 0
    const want = priceShiftPay({ start: shift.start_time, end: shift.end_time, rateCents: 5000, employmentType: 'casual', awards: awardContextFor('cafe', 'VIC').awards, state: 'VIC' })
    expect(priced.cost_cents).toBe(want.cents)
  })
})
