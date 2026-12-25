import { beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-7 — running the day: who is in now, someone calls in sick, and the one requests inbox.
 * MUTATIONS (each turns the named test red): drop the absent check in whosIn; call a break "in"; leave putLeaveOnRoster out of the leave route;
 * show a manager their own request; give a casual with no balance a null.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => null }))
import { reset, rowsOf, state } from './team3-fake-db'
import { GET as GETin } from '@/app/api/staff/whos-in/route'
import { GET as GETrequests } from '@/app/api/staff/requests/route'
import { GET as GETcover, POST as POSTcover } from '@/app/api/staff/cover/route'
import { POST as POSTshift } from '@/app/api/staff/roster/shift/route'
import { PATCH as PATCHleave } from '@/app/api/staff/leave/[id]/route'
import { shiftForClockIn } from './rostered'
import { balanceFor } from './requests-inbox'
import { byArea, draftFor, whosIn, type InSheet, type InShift } from './whos-in'

type J = Record<string, any>
const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, ANA = uid(1), BEN = uid(2), CAS = uid(3), MIA = uid(4), D = '2027-02-01'
const shift = (id: string, staff: string, a: string, z: string, x: J = {}): InShift => ({ id, staff_member_id: staff, week_start: D, start_time: `${D}T${a}:00`, end_time: `${D}T${z}:00`, break_minutes: 0, area_id: 'k', area_name: 'Kitchen', role: null, source: 'roster', ...x })
const sheet = (staff: string, a: string, x: Partial<InSheet> = {}): InSheet => ({ staff_member_id: staff, in: `${D}T${a}`, out: null, state: 'working', break_since: null, ...x })
const one = (now: string, shifts: InShift[], sheets: InSheet[] = [], leave: J[] = []) => whosIn({ now: `${D}T${now}`, people: [{ id: ANA, name: 'Ana Lee', first: 'Ana', department: 'Bar' }], shifts, sheets, leave: leave as never, match: (l, id, t) => shiftForClockIn(l, id, t) })[0]

describe('who is in now', () => {
  const s = shift('1', ANA, '09:00', '15:00')
  it('on time, a few minutes late, and late, each with the minutes in words', () => {
    expect(one('10:00', [s], [sheet(ANA, '08:58')])).toMatchObject({ state: 'in', late_minutes: null, words: 'In 8:58 am' })
    expect(one('10:00', [s], [sheet(ANA, '09:03')])).toMatchObject({ state: 'in', late_minutes: 3 })
    expect(one('10:00', [s], [sheet(ANA, '09:12')])).toMatchObject({ state: 'late', late_minutes: 12, words: 'In 9:12 am, 12 min late' })
  })
  it('a break is a break, not in', () => { expect(one('12:10', [s], [sheet(ANA, '09:00', { state: 'on_break', break_since: `${D}T12:01` })])).toMatchObject({ state: 'on-break', words: 'Break since 12:01 pm' }) })
  it('not turned up counts the minutes so far; due later has none', () => {
    expect(one('09:25', [s])).toMatchObject({ state: 'not-in', group: 'missing', late_minutes: 25, words: 'Not in, 25 min late' })
    expect(one('08:00', [s])).toMatchObject({ state: 'not-in', group: 'next', late_minutes: null, words: 'Due 9 am' })
  })
  it('someone marked sick is not chased as missing', () => { expect(one('09:25', [{ ...s, absent: { reason: 'Sick' } }])).toMatchObject({ state: 'not-today', group: 'off', words: 'Not coming: sick' }) })
  it('finished, never clocked in, on leave, and not on', () => {
    expect(one('16:00', [s], [sheet(ANA, '09:00', { state: 'out', out: `${D}T15:02` })])).toMatchObject({ state: 'done', words: 'Left 3:02 pm' })
    expect(one('16:00', [s])).toMatchObject({ state: 'not-in', group: 'never', late_minutes: null, words: 'No clock-in, due 9 am' })
    expect(one('10:00', [], [], [{ staff_id: ANA, start_date: D, end_date: D, status: 'approved' }]).words).toBe('On leave')
    expect(one('10:00', [], [], [{ staff_id: ANA, start_date: D, end_date: D, status: 'pending' }]).words).toBe('Not on today')
  })
  it('a second shift the same day is due, not missing, after the first is done', () => { expect(one('14:00', [shift('1', ANA, '07:00', '11:00'), shift('2', ANA, '16:00', '19:00')], [sheet(ANA, '07:00', { state: 'out', out: `${D}T11:00` })])).toMatchObject({ group: 'next', words: 'Due 4 pm' }) })
  it('last night’s shift still counts while it runs', () => { expect(one('01:00', [shift('1', ANA, '21:00', '05:00', { start_time: '2027-01-31T21:00:00', end_time: `${D}T05:00:00` })])).toMatchObject({ state: 'not-in', late_minutes: 240 }) })
  it('the area is the part of the shift they are in, and the ones to act on come first', () => {
    const p = shift('1', ANA, '09:00', '15:00', { break_minutes: 30, parts: [{ kind: 'work', min: 120, area_id: 'k', area_name: 'Kitchen' }, { kind: 'break', min: 30 }, { kind: 'work', min: 210, area_id: 'b', area_name: 'Bar' }] })
    expect(one('10:00', [p]).area).toBe('Kitchen'); expect(one('12:00', [p]).area).toBe('Bar')
    const r = byArea([{ ...one('10:00', [s], [sheet(ANA, '09:00')]), id: 'x' }, { ...one('10:00', [s]), id: 'y' }], ['Kitchen']); expect(r.areas[0].rows.map(x => x.id)).toEqual(['y', 'x'])
    expect(byArea([{ ...one('10:00', [s], [sheet(ANA, '09:00')]), area: 'Bar' }, one('10:00', [s])], ['Bar', 'Kitchen']).areas.map(a => a.name)).toEqual(['Kitchen', 'Bar'])
  })
  it('the draft text says when they were due', () => { expect(draftFor(one('09:25', [s]), 'Sip')).toContain('due at 9 am') })
})

const person = (id: string, first: string, x: J = {}) => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: 'Lee', preferred_name: null, status: 'active', employment_type: 'part_time', pay_rate_cents: 3000, mobile: '0400 000 00' + id.slice(-1), custom_fields: { hr: { week_hours: 20 } }, updated_at: '2027-01-01T00:00:00Z', ...x })
const saved = (id: string, staff: string, day: string, x: J = {}) => ({ id, staff_member_id: staff, staff_name: 'x', staff_color: '#111', outlet_id: 'o1', area_id: null, area_name: null, role: null, start_time: `${day}T09:00:00`, end_time: `${day}T15:00:00`, break_minutes: 0, hours: 6, cost_cents: 100, notes: null, ai_generated: false, confirmed_by_staff: true, status: 'published', ...x })
const get = async (f: unknown, q = '') => { const r = await (f as (r: Request) => Promise<Response>)(new Request('http://t/x' + q)); return { status: r.status, body: await r.json() as J } }
const send = async (f: unknown, body: J, id?: string) => { const r = await (f as (r: Request, c?: unknown) => Promise<Response>)(new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: { id } }); return { status: r.status, body: await r.json() as J } }
const roster = () => (rowsOf('pos_rosters')[0].shifts as J[]).filter(s => s.start_time)

describe('through the real routes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T22:25:00Z') }) // 9:25 am in Melbourne, Monday 1 February 2027
    reset({
      businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Sip', industry: 'cafe', business_state: 'VIC' }],
      staff_members: [person(ANA, 'Ana'), person(BEN, 'Ben'), person(CAS, 'Cas', { employment_type: 'casual', custom_fields: {} }), person(MIA, 'Mia', { user_id: 'u-mia', portal_enabled: true, custom_fields: { hr: { permissions: ['approve_leave', 'edit_roster'] } } })],
      pos_rosters: [{ id: uid(90), business_id: 'b1', outlet_id: 'o1', week_start: D, status: 'published', published: true, updated_at: '2027-01-20T00:00:00Z', shifts: [saved('s1', ANA, D), saved('s2', BEN, D, { start_time: D + 'T16:00:00', end_time: D + 'T20:00:00', hours: 4 }), saved('s3', ANA, '2027-02-04')] }],
      staff_leave: [{ id: uid(70), business_id: 'b1', staff_id: ANA, leave_type: 'annual', start_date: '2027-02-04', end_date: '2027-02-05', days_taken: 2, status: 'pending', notes: null }, { id: uid(71), business_id: 'b1', staff_id: BEN, leave_type: 'annual', start_date: '2027-02-05', end_date: '2027-02-05', days_taken: 1, status: 'approved', notes: null }, { id: uid(72), business_id: 'b1', staff_id: MIA, leave_type: 'annual', start_date: '2027-02-10', end_date: '2027-02-10', days_taken: 1, status: 'pending', notes: null }],
      staff_shifts: [], shift_swaps: [], pos_timesheets: [], staff_availability: [], staff_areas: [], staff_leave_balances: [], audit_logs: [], agent_settings: [], pos_outlets: [{ id: 'o1', business_id: 'b1', is_default: true, is_active: true }],
    })
    return () => { vi.useRealTimers() }
  })
  it('sick: marked, an open shift for the gap, a free person put on, and who is in follows', async () => {
    expect((await get(GETin)).body.rows.find((r: J) => r.id === ANA)).toMatchObject({ state: 'not-in', late_minutes: 25 })
    const a = await send(POSTshift, { action: 'absent', week_start: D, shift_id: 's1', staff_id: ANA, reason: 'Sick', open: true })
    expect(a.status).toBe(200); expect(a.body.open_ids).toHaveLength(1)
    const c = await get(GETcover, '?shift_id=' + a.body.open_ids[0]), who = (id: string) => c.body.people.find((p: J) => p.id === id)
    expect(who(ANA).busy).toBeTruthy()                       // the sick person is not offered their own shift
    expect(who(CAS)).toMatchObject({ busy: null, agreed: null }); expect(who(MIA).busy).toBeNull(); expect(c.body.started).toBe(true)
    expect(who(BEN)).toMatchObject({ busy: null, agreed: 20, hours_week: 4 })
    expect((await send(POSTcover, { shift_id: a.body.open_ids[0], action: 'assign', staff_id: CAS })).status).toBe(200)
    expect(roster().find(s => s.id === 's1')!.absent.reason).toBe('Sick')
    expect(roster().some(s => s.staff_member_id === CAS && s.start_time === D + 'T09:00:00')).toBe(true)
    const rows = (await get(GETin)).body.rows
    expect(rows.find((r: J) => r.id === ANA).words).toBe('Not coming: sick'); expect(rows.find((r: J) => r.id === CAS).state).toBe('not-in')
  })
  it('a yes to leave takes them off the shifts it covers, and only those; a no changes nothing', async () => {
    const before = JSON.stringify(roster()); expect((await send(PATCHleave, { status: 'declined' }, uid(72))).status).toBe(200); expect(JSON.stringify(roster())).toBe(before)
    const r = await send(PATCHleave, { status: 'approved' }, uid(70)); expect(r.status).toBe(200); expect(r.body.roster).toMatchObject({ empty: 1, missed: [] })
    expect(roster().find(s => s.id === 's3')!.absent).toMatchObject({ reason: 'On leave', leave_id: uid(70) }); expect(roster().find(s => s.id === 's1')!.absent ?? null).toBeNull()
  })
  it('the inbox: leave with who else is off, claims, one count; a manager sees leave only and never their own', async () => {
    rowsOf('shift_swaps').push({ id: uid(60), business_id: 'b1', requester_id: CAS, target_id: null, shift_date: '2027-02-03', status: 'pending', created_at: '2027-01-30T00:00:00Z', notes: JSON.stringify({ v: 1, kind: 'claim', shift: { shift_id: 'x', week_start: D, start: '2027-02-03T09:00:00', end: '2027-02-03T12:00:00', role: null }, peer: 'none', message: null }) }, { id: uid(61), business_id: 'b1', requester_id: ANA, target_id: BEN, shift_date: D, status: 'pending', created_at: '2027-01-30T00:00:00Z', notes: JSON.stringify({ v: 1, kind: 'offer', shift: { shift_id: 's1', week_start: D, start: D + 'T09:00:00', end: D + 'T15:00:00', role: null }, peer: 'yes', message: null }) })
    const o = (await get(GETrequests)).body
    expect(o.count).toBe(4); expect(o.rows.find((r: J) => r.id === uid(70))).toMatchObject({ kind: 'leave', others: ['Ben Lee'], shifts: 1, balance: { days: null } }); expect(o.rows.find((r: J) => r.id === uid(60))).toMatchObject({ kind: 'open-shift', passed: false }); expect(o.rows.find((r: J) => r.id === uid(61))).toMatchObject({ kind: 'swap', passed: true })
    state.user = { id: 'u-mia' }
    const m = (await get(GETrequests)).body; expect(m.rows.map((r: J) => r.id)).toEqual([uid(70)])
    expect((await get(GETin)).body.phones).toBeNull()        // numbers are the owner's
  })
})

describe('the balance beside a leave request', () => {
  it('is the stored one; none builds up for a casual; not set is unknown, never 0', () => {
    expect(balanceFor('annual', 'part_time', [{ leave_type: 'annual', remaining_days: 6.5 }])).toMatchObject({ days: 6.5 })
    expect(balanceFor('unpaid', 'casual', [])).toEqual({ days: 0, words: 'Casual, so no paid leave builds up' })
    expect(balanceFor('annual', 'part_time', [])).toMatchObject({ days: null })
    expect(balanceFor('personal', 'full_time', [{ leave_type: 'sick', remaining_days: 3 }])).toMatchObject({ days: 3 })
  })
})
