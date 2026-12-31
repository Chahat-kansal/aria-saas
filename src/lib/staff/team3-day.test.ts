import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 parity rows 7, 11, 21, 62, 83 and 94 — the running day: late alerts, wages against sales so far, cover for someone away for
 * days, why the forecast moved, and two more reports. MUTATION CHECK: see RUN-TEAM-3.md.
 */
const push = vi.hoisted(() => ({ sent: [] as Array<Record<string, string>>, seen: new Set<string>() }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/push/notifyOwner', () => ({ notifyOwner: async (p: Record<string, string>) => { if (push.seen.has(p.subject_id)) return { status: 'deduped' }; push.seen.add(p.subject_id); push.sent.push(p); return { status: 'sent' } } }))

vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))

import { reset, rowsOf } from './team3-fake-db'
import { POST as rulesPost } from '@/app/api/staff/rules/route'
import { loadAttention } from './attention'
import { coverPlan } from './cover-plan'
import { reassignShift } from './shift-requests-store'
import { tellOwnerLate, venuesWantingLateAlerts } from './late-alert'
import { dayOutlook } from './outlook'
import { loadReport } from './report-data'
import { READY, runReport } from './report-builder'
import { saveTeamRules } from './team-rules'

const SAM = '22222222-2222-4222-8222-222222222222', MIA = '33333333-3333-4333-8333-333333333333', LEO = '55555555-5555-4555-8555-555555555555', WEEK = '2026-12-14'
type J = Record<string, any>
const NAME: Record<string, string> = { [SAM]: 'Sam Ortiz', [MIA]: 'Mia Chen', [LEO]: 'Leo Park' }
const shift = (id: string, who: string, day: string, a: string, b: string, x: J = {}) => ({ id, staff_member_id: who, staff_name: NAME[who], start_time: `${day}T${a}:00`, end_time: `${day}T${b}:00`, break_minutes: 0, role: null, status: 'scheduled', ...x })
const sheet = (id: string, who: string, a: string, b: string | null) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: NAME[who], clock_in: a, clock_out: b, break_minutes: 0, break_type: 'unpaid', hours_worked: null, pay_rate_cents: null, approved: false, allowances: null, outlet_id: null })
const now = new Date('2026-12-15T23:20:00Z')   // Wed 16 Dec, 10:20 in Melbourne
const roster = (shifts: unknown[], published = true) => rowsOf('pos_rosters').push({ id: 'r1', business_id: 'b1', outlet_id: 'o1', week_start: WEEK, published, status: published ? 'published' : 'draft', shifts, updated_at: 'x' })

beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] }); push.sent.length = 0; push.seen.clear()
  const p = { business_id: 'b1', status: 'active', end_date: null, start_date: '2025-01-01', position: 'Barista', employment_type: 'casual', pay_rate_cents: 3500, portal_enabled: true, updated_at: 'x', custom_fields: {}, date_of_birth: null, mobile: '0400000000' }
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip', industry: 'cafe', business_state: 'VIC' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Fitzroy', is_default: true, is_active: true }],
    staff_members: [{ ...p, id: SAM, first_name: 'Sam', last_name: 'Ortiz', emergency_contact_name: 'Ana', emergency_contact_phone: '0411', emergency_contact_relationship: 'Sister' }, { ...p, id: MIA, first_name: 'Mia', last_name: 'Chen', pay_rate_cents: 3000 }, { ...p, id: LEO, first_name: 'Leo', last_name: 'Park', pay_rate_cents: 4000 }],
    pos_rosters: [], pos_timesheets: [], pos_sales: [], staff_shifts: [], staff_documents: [], training_certificates: [], staff_leave: [], staff_availability: [], shift_swaps: [], staff_leave_balances: [], agent_settings: [],
  })
})

describe('someone has not clocked in', () => {
  const late = () => { roster([shift('a', SAM, '2026-12-16', '10:00', '16:00'), shift('b', MIA, '2026-12-16', '10:15', '16:00'), shift('c', LEO, '2026-12-16', '07:00', '16:00')]); rowsOf('pos_timesheets').push(sheet('t0', SAM, '2026-12-14T00:00:00Z', '2026-12-14T04:00:00Z')) }
  it('says nothing until the owner switches it on', async () => { late(); expect(await tellOwnerLate('b1', now)).toBe(0); expect(await venuesWantingLateAlerts()).toEqual([]); expect(push.sent).toEqual([]) })
  it('tells once a shift, after 10 minutes, and not about something hours old', async () => {
    late(); await saveTeamRules('b1', { tell_owner_late: true }); expect(await venuesWantingLateAlerts()).toEqual(['b1'])
    expect(await tellOwnerLate('b1', now)).toBe(1); expect(push.sent[0]).toMatchObject({ title: 'Sam Ortiz has not clocked in', body: 'They were due at 10 am. Open Staff to call them or find cover.' })
    expect(await tellOwnerLate('b1', new Date(now.getTime() + 15 * 60_000))).toBe(1); expect(push.sent.map(s => s.title)).toEqual(['Sam Ortiz has not clocked in', 'Mia Chen has not clocked in'])   // Mia now, Sam not again
  })
  it('MS-OFF-SWITCH: on and then off through the route, nobody is buzzed', async () => {
    const set = async (on: boolean) => expect((await (rulesPost as (r: Request) => Promise<Response>)(new Request('http://t', { method: 'POST', body: JSON.stringify({ action: 'settings', tell_owner_late: on }) }))).status).toBe(200)
    late(); await set(true); expect(await venuesWantingLateAlerts()).toEqual(['b1']); await set(false); expect(await venuesWantingLateAlerts()).toEqual([]); expect(await tellOwnerLate('b1', now)).toBe(0); expect(push.sent).toEqual([])
  })
  it('is quiet once they clock in, when they said they can’t, and where nobody uses the clock', async () => {
    late(); await saveTeamRules('b1', { tell_owner_late: true })
    rowsOf('pos_timesheets').push(sheet('t1', SAM, '2026-12-15T23:18:00Z', null)); expect(await tellOwnerLate('b1', now)).toBe(0)
    rowsOf('pos_timesheets').length = 0; expect(await tellOwnerLate('b1', now)).toBe(0)
  })
})

describe('today so far', () => {
  it('counts finished shifts and people still on, at award rates, against today’s completed sales', async () => {
    rowsOf('pos_timesheets').push(sheet('a', SAM, '2026-12-15T20:20:00Z', '2026-12-15T22:20:00Z'), sheet('b', MIA, '2026-12-15T22:20:00Z', null))
    rowsOf('pos_sales').push({ id: 's1', business_id: 'b1', status: 'completed', total_amount: 400, created_at: '2026-12-15T22:00:00Z' }, { id: 's2', business_id: 'b1', status: 'draft', total_amount: 900, created_at: '2026-12-15T22:00:00Z' }, { id: 's3', business_id: 'b1', status: 'completed', total_amount: 500, created_at: '2026-12-14T22:00:00Z' })
    const t = (await loadAttention('b1', now)).labour_today
    expect(t).toMatchObject({ on_now: 1, unknown_pay: 0, sales: 400 }); expect(t.wages_cents).toBeGreaterThanOrEqual(7000 + 3000); expect(t.pct).toBe(+(t.wages_cents / 400).toFixed(1))
  })
  it('gives no percentage when a wage is not known', async () => {
    rowsOf('staff_members')[1].pay_rate_cents = null; rowsOf('pos_timesheets').push(sheet('a', SAM, '2026-12-15T20:20:00Z', '2026-12-15T22:20:00Z'), sheet('b', MIA, '2026-12-15T22:20:00Z', null))
    rowsOf('pos_sales').push({ id: 's1', business_id: 'b1', status: 'completed', total_amount: 400, created_at: '2026-12-15T22:00:00Z' })
    expect((await loadAttention('b1', now)).labour_today).toMatchObject({ unknown_pay: 1, pct: null })
  })
})

describe('someone is away for days', () => {
  it('lists each shift with who is free, cheapest first, and does not pick one person twice without rest', async () => {
    roster([shift('a', SAM, '2026-12-17', '08:00', '14:00'), shift('b', SAM, '2026-12-17', '16:00', '20:00'), shift('c', SAM, '2026-12-19', '08:00', '14:00'), shift('d', LEO, '2026-12-19', '09:00', '12:00'), shift('old', SAM, '2026-12-14', '08:00', '14:00')])
    const p = await coverPlan('b1', SAM, '2026-12-14', '2026-12-20', now)
    expect(p.shifts.map(s => [s.id, s.pick, s.free.map(f => f.name)])).toEqual([['a', MIA, ['Mia Chen', 'Leo Park']], ['b', LEO, ['Mia Chen', 'Leo Park']], ['c', MIA, ['Mia Chen']]])
    expect((await reassignShift('b1', WEEK, 'a', MIA, { from: SAM, agreed: false })).ok).toBe(true)
    expect((await coverPlan('b1', SAM, '2026-12-14', '2026-12-20', now)).shifts.map(s => s.id)).toEqual(['b', 'c'])
  })
})

describe('why the forecast moved', () => {
  const h = (d: string, sales: number, w: number, s = 0, e = 0) => ({ forecast_date: d, predicted_revenue: sales, weather_adjustment_pct: w, school_holiday_adjustment_pct: s, event_adjustment_pct: e })
  it('weighs each hour by what it sells, and says nothing about a day with no sales to move', () => {
    expect(dayOutlook([h('2026-12-26', 100, -12, 20), h('2026-12-26', 300, 0, 20), h('2026-12-26', 0, -50, 20), h('2026-12-27', 0, -10, 20), h('2026-12-28', 100, 0)])).toEqual([{ date: '2026-12-26', reasons: [{ what: 'weather', pct: -3 }, { what: 'school holidays', pct: 20 }] }])
  })
})

describe('two more reports', () => {
  const run = async (id: string) => { const def = READY.find(r => r.id === id)!.def, d = await loadReport('b1', def, now); if ('error' in d) throw new Error(d.error); return { d, r: runReport(def, d.rows) } }
  it('jobs: started, published shifts only, ticked or not', async () => {
    roster([shift('a', SAM, '2026-12-15', '08:00', '14:00', { tasks: [{ id: '1', title: 'Fridge temps', done_at: '2026-12-15T00:30:00Z' }, { id: '2', title: 'Mop', done_at: null }] }), shift('z', MIA, '2026-12-16', '14:00', '18:00', { tasks: [{ id: '3', title: 'Later', done_at: null }] })])
    const { d } = await run('jobs'); expect(d.rows.map(r => [r.job, r.state, r.at])).toEqual([['Fridge temps', 'Done', '11:30'], ['Mop', 'Not ticked', null]])
  })
  it('contacts: who is on the team now, and who has none', async () => {
    rowsOf('staff_members')[2].status = 'terminated'; const { d } = await run('contacts')
    expect(d.rows.map(r => [r.person, r.contact])).toEqual([['Sam Ortiz', 'Ana'], ['Mia Chen', null]]); expect(d.notes[0]).toContain('Mia Chen')
  })
})
