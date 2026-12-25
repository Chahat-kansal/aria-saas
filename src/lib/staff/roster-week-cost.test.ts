import { describe, expect, it, vi } from 'vitest'
/**
 * TEAM-7 — the roster and the pay run agree on what a week costs, overtime past the week's hours included. The same shifts are priced three
 * ways: the cost card (priceRoster), the save (hydrateShiftCosts) and the pay run (applyPenaltyRates, from timesheets worked exactly as
 * rostered). Dollars are only compared with each other: that the two agree, not that either is a Fair Work figure.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { reset } from './team3-fake-db'
import { applyPenaltyRates } from './payroll'
import { awardContextFor, hydrateShiftCosts, loadPayPersons, type ShiftEntry } from './roster'
import { priceRoster } from './roster-price'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { weekBefore } from './week-hours'

const TZ = 'Australia/Melbourne', RATE = 4000, ID = '00000000-0000-4000-8000-000000000001', ctx = awardContextFor('retail', 'VIC', TZ)
// 7 to 13 December 2026: no public holiday in Victoria. Melbourne is UTC+11.
const on = (d: number, from = '09:00', to = '17:30', brk = 30): ShiftEntry => ({ id: `s${d}${from}`, staff_member_id: ID, staff_name: 'Ana Lee', staff_color: '#000', outlet_id: null, area_id: null, area_name: null, role: null, start_time: `2026-12-${String(d).padStart(2, '0')}T${from}:00`, end_time: `2026-12-${String(d).padStart(2, '0')}T${to}:00`, break_minutes: brk, hours: 0, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })
const utc = (naive: string) => new Date(naive + '+11:00').toISOString()
const set = (type: string, agreed: number | null) => reset({
  businesses: [{ id: 'b1', industry: 'retail', business_state: 'VIC' }],
  staff_members: [{ id: ID, business_id: 'b1', first_name: 'Ana', last_name: 'Lee', status: 'active', employment_type: type, pay_rate_cents: RATE, custom_fields: agreed ? { hr: { week_hours: agreed } } : {} }], staff_pay_rates: [],
})
async function threeWays(type: string, agreed: number | null, shifts: ShiftEntry[]) {
  set(type, agreed)
  const card = priceRoster(shifts, [], Object.fromEntries(shifts.map(s => [s.id, RATE])), [], ctx, { [ID]: type }, undefined, { agreed: { [ID]: agreed } })
  const saved = await hydrateShiftCosts(shifts, 'b1', supabaseAdmin, shifts)
  const paid = applyPenaltyRates([{ staff_member_id: ID, staff_name: 'Ana Lee', employment_type: type, hourly_rate_cents: RATE, gross_pay_cents: 0, superannuation_rate: 12, pay_frequency: 'weekly', tax_free_threshold: true } as never],
    shifts.map(s => ({ staff_member_id: ID, clock_in: utc(s.start_time), clock_out: utc(s.end_time), hours_worked: (Date.parse(s.end_time) - Date.parse(s.start_time)) / 3_600_000 - s.break_minutes / 60, break_minutes: s.break_minutes, break_type: 'unpaid', pay_rate_cents: RATE, total_pay_cents: 0 })), { ctx, timezone: TZ, persons: await loadPayPersons('b1', [ID]) })
  return { card: card.totals.cost_cents, saved: saved.reduce((t, s) => t + s.cost_cents, 0), paid: paid[0].gross_pay_cents, over: card.totals.overtime_hours, alone: (await hydrateShiftCosts(shifts, 'b1', supabaseAdmin)).reduce((t, s) => t + s.cost_cents, 0) }
}
const DAYS = [7, 8, 9, 10, 11, 12]
describe('one week, one total: the cost card, the saved roster and the pay run', () => {
  it.each([
    ['full-time, six 8-hour days', 'full_time', 38, DAYS.map(d => on(d)), 10],
    ['full-time, five long days: past the day and past the week, never twice', 'full_time', 38, DAYS.slice(0, 5).map(d => on(d, '08:00', '18:30')), 12],
    ['part-time, past the hours they agreed', 'part_time', 20, DAYS.slice(0, 4).map(d => on(d)), 12],
    ['casual, six days', 'casual', null, DAYS.map(d => on(d)), 10],
    ['given out of order', 'full_time', 38, [12, 9, 7, 11, 8, 10].map(d => on(d)), 10],
  ] as const)('%s', async (_n, type, agreed, shifts, over) => {
    const r = await threeWays(type, agreed, [...shifts])
    expect(r.card).toBe(r.paid); expect(r.saved).toBe(r.paid); expect(r.over).toBeCloseTo(over, 6); expect(r.paid).toBeGreaterThan(r.alone)
  })
  it('a week inside its hours costs what it always did', async () => { const r = await threeWays('full_time', 38, DAYS.slice(0, 4).map(d => on(d))); expect(r.card).toBe(r.paid); expect(r.saved).toBe(r.alone); expect(r.over).toBe(0) })
})
describe('what counts towards the week', () => {
  const who = { employment_type: 'full_time', week_hours: 38 }, sat = on(12), before = DAYS.slice(0, 5).map(d => on(d))
  it('earlier shifts, not later ones, not the shift itself, not one they are absent from, not another person or another week', () => {
    const w = weekBefore(sat, [...before.slice(0, 2), { ...before[2], absent: { reason: 'sick' } }, sat, on(13), { ...on(10), id: 'x', staff_member_id: 'other' }, on(6)], TZ, who)!
    expect(w.before.map(b => b.day)).toEqual(['2026-12-07', '2026-12-08'])
  })
  it('a published shift at another site counts: Saturday is overtime because of Monday to Friday there', () => {
    const cost = (elsewhere: ShiftEntry[]) => priceRoster([sat], [], { [sat.id]: RATE }, [], ctx, { [ID]: 'full_time' }, undefined, { agreed: { [ID]: 38 }, elsewhere }).totals
    expect(cost(before).overtime_hours).toBe(8); expect(cost(before).cost_cents!).toBeGreaterThan(cost([]).cost_cents!)
  })
})
