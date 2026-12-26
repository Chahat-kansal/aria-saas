import { beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-7 — running the day: who is in now, someone calls in sick, and the one requests inbox.
 * MUTATIONS (each turns the named test red): drop the absent check in whosIn; call a break "in"; leave putLeaveOnRoster out of the leave route;
 * show a manager their own request; give a casual with no balance a null;
 * let a waiting "can't work" count; keep the old week after a yes; leave the sick person's shift whole; open the rest from the shift's start.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}), noticeNow: async () => undefined }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => null }))
import { COLUMNS, reset, rowsOf, state } from './team3-fake-db'
import { GET as GETin } from '@/app/api/staff/whos-in/route'
import { GET as GETrequests } from '@/app/api/staff/requests/route'
import { GET as GETcover, POST as POSTcover } from '@/app/api/staff/cover/route'
import { POST as POSTshift } from '@/app/api/staff/roster/shift/route'
import { PATCH as PATCHleave } from '@/app/api/staff/leave/[id]/route'
import { POST as POSThome } from '@/app/api/staff/whos-in/home/route'
import { POST as POSTowner } from '@/app/api/staff/availability/route'
import { PATCH as PATCHavail } from '@/app/api/staff/availability/[id]/route'
import { GET as GETmine, POST as POSTmine } from '@/app/api/staff/portal/availability/route'
import { forgetAvailability } from './availability-requests'
import { loadAbsences, shiftForClockIn } from './rostered'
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
  const onClock = (at: string, allowances: unknown = []) => rowsOf('pos_timesheets').push({ id: uid(50), business_id: 'b1', staff_member_id: ANA, staff_name: 'Ana Lee', clock_in: at, clock_out: null, break_minutes: 0, pay_rate_cents: 3000, allowances, status: 'active', approved: false, updated_at: at })
  it('home sick: clocked out at the real time, the shift ends then, the rest is open, nothing on leave unless asked', async () => {
    vi.setSystemTime(new Date('2027-02-01T00:40:00Z')) // 11:40 am
    onClock('2027-01-31T22:02:00Z'); expect((await get(GETin)).body.rows.find((r: J) => r.id === ANA)).toMatchObject({ state: 'in', on: { minutes: 158 }, today: [{ cant: false }] })
    const r = await send(POSThome, { staff_id: ANA, shift_id: 's1', week_start: D, record: false }); expect(r.status).toBe(200); expect(r.body).toMatchObject({ out: '11:40', open: 1, missed: [], recorded: false })
    expect(rowsOf('pos_timesheets')[0].clock_out).toBe('2027-02-01T00:40:00.000Z'); expect(rowsOf('staff_leave').filter(l => l.leave_type === 'sick')).toHaveLength(0)
    expect(roster().find(s => s.id === 's1')).toMatchObject({ start_time: D + 'T09:00:00', end_time: D + 'T11:40:00' })
    expect(rowsOf('staff_shifts')).toMatchObject([{ status: 'open', start_time: '2027-02-01T00:40:00.000Z', end_time: '2027-02-01T04:00:00.000Z' }])
    expect((await get(GETin)).body.rows.find((r: J) => r.id === ANA)).toMatchObject({ state: 'done', on: null }); expect((await send(POSThome, { staff_id: ANA, shift_id: 's1', week_start: D })).status).toBe(409)
  })
  it('home sick with the time off recorded, on a break, and a shift past midnight', async () => {
    vi.setSystemTime(new Date('2027-02-01T00:40:00Z')); onClock('2027-01-31T22:02:00Z', [{ type: 'break', start: '2027-02-01T00:30:00Z', end: null }])
    expect((await send(POSThome, { staff_id: ANA, shift_id: 's1', week_start: D, record: true })).body).toMatchObject({ recorded: true, missed: [] }); expect(rowsOf('pos_timesheets')[0].break_minutes).toBe(10)
    expect(rowsOf('staff_leave').find(l => l.leave_type === 'sick')).toMatchObject({ staff_id: ANA, start_date: D, notes: 'Part day 11:40 to 15:00. Went home sick' })
    rowsOf('pos_timesheets').length = 0; rowsOf('staff_shifts').length = 0; (rowsOf('pos_rosters')[0].shifts as J[]).push(saved('n1', ANA, D, { start_time: D + 'T21:00:00', end_time: '2027-02-02T05:00:00' })); vi.setSystemTime(new Date('2027-02-01T12:30:00Z')) // 11:30 pm
    onClock('2027-02-01T10:00:00Z'); const n = (await send(POSThome, { staff_id: ANA, shift_id: 'n1', week_start: D, record: true })).body; expect(n.recorded).toBe(false); expect(n.missed[0]).toContain('past midnight')
    expect(roster().find(s => s.id === 'n1')!.end_time).toBe(D + 'T23:30:00'); expect(rowsOf('staff_shifts')).toMatchObject([{ start_time: '2027-02-01T12:30:00.000Z', end_time: '2027-02-01T18:00:00.000Z' }])
  })
  it('who is in keeps what the older cards alone showed: drafts, people off the list, names with no record', async () => {
    (rowsOf('pos_rosters')[0].shifts as J[]).push(saved('z', uid(99), D, { staff_name: 'Old Hand' })); rowsOf('pos_timesheets').push({ id: uid(51), business_id: 'b1', staff_member_id: null, staff_name: 'Temp', clock_in: '2027-01-31T22:00:00Z', clock_out: null, allowances: [] })
    const b = (await get(GETin)).body; expect(b.others).toMatchObject([{ name: 'Old Hand', start: D + 'T09:00:00' }]); expect(b.unlinked).toMatchObject([{ name: 'Temp', minutes: 25 }]); expect(b.draft).toBe(false)
    Object.assign(rowsOf('pos_rosters')[0], { published: false, status: 'draft' }); const c = (await get(GETin)).body; expect(c.draft).toBe(true); expect(c.drafted.length).toBe(3)
  })

  describe('a "can’t work", before and after the database can hold a request', () => {
    // TEAM-8 — a save names the stored rows it was showing, as the app now does.
    const week = async (...d: number[]) => send(POSTmine, { seen: (await get(GETmine)).body.seen, replace_recurring: true, recurring: d.map(day_of_week => ({ day_of_week, unavailable_from: '00:00', unavailable_until: '23:59' })) }), counts = async () => (await loadAbsences('b1', D, D)).unavailable.map(u => u.day_of_week ?? u.specific_date)
    // ddl-pack/26 went to production on 26 Dec 2026. `plain` is the table before it: the code still answers for both.
    const plain = COLUMNS.staff_availability.filter(c => !['status', 'decided_by', 'decided_at'].includes(c)), request = () => { COLUMNS.staff_availability = [...plain, 'status', 'decided_by', 'decided_at']; forgetAvailability(); for (const r of rowsOf('staff_availability')) r.status = 'approved' }
    beforeEach(() => { COLUMNS.staff_availability = [...plain]; forgetAvailability(); state.user = { id: 'u-mia' }; rowsOf('staff_availability').push({ id: uid(80), business_id: 'b1', staff_member_id: MIA, day_of_week: 2, specific_date: null, is_recurring: true, unavailable_from: null, unavailable_until: null, reason: null }); return () => { COLUMNS.staff_availability = [...plain]; forgetAvailability() } })
    it('today: it counts at once and nothing waits', async () => {
      const one = await send(POSTmine, { specific_date: '2027-02-09' }); expect(one.status).toBe(201); expect(one.body.waiting).toBe(false); expect(await counts()).toEqual([2, '2027-02-09'])
      expect((await get(GETmine)).body).toMatchObject({ asks: false, week: null }); state.user = { id: 'u-owner' }; const i = (await get(GETrequests)).body; expect(i.availability_asks).toBe(false); expect(i.rows.some((r: J) => r.kind === 'availability')).toBe(false)
      expect((await send(PATCHavail, { status: 'approved' }, uid(80))).status).toBe(404)
    })
    it('today, to the letter: the row saved has only the columns there are, and the staff app is shown the same rows it always was', async () => {
      state.may_delete = ['staff_availability']; const old = ['business_id', 'created_at', 'day_of_week', 'id', 'is_recurring', 'reason', 'staff_member_id', 'unavailable_from', 'unavailable_until']
      expect((await week(3, 4)).body).toEqual({ ok: true, waiting: false, lands_on: [] }); expect(await counts()).toEqual([3, 4])   // the new week replaces the old at once
      for (const r of rowsOf('staff_availability')) expect(Object.keys(r).sort()).toEqual(old)
      const d = await send(POSTmine, { specific_date: '2027-02-09', unavailable_from: '09:00', unavailable_until: '12:00', reason: 'Dentist' }); expect(d.status).toBe(201)
      expect(Object.keys(rowsOf('staff_availability')[2]).sort()).toEqual([...old.filter(k => k !== 'day_of_week'), 'specific_date'].sort())
      const shown = (await get(GETmine)).body; expect(shown.week).toBeNull(); expect(shown.asks).toBe(false); expect([...shown.availability].sort((a: J, b: J) => String(a.id).localeCompare(b.id))).toEqual([...rowsOf('staff_availability')].sort((a, b) => String(a.id).localeCompare(String(b.id))))
    })
    // Every route that touches this table, run against
    // the database as it is, names none of them but the one question "is the column there?", whose answer (42703) is handled. With the columns, all of them run.
    it('without the columns nothing names them except the question itself; with them every use runs', async () => {
      const NEW = ['insert status', 'eq status', 'update status', 'update decided_by', 'update decided_at'], named = () => [...new Set(state.touched.filter(t => /^staff_availability \w+ (status|decided_by|decided_at)$/.test(t)).map(t => t.replace('staff_availability ', '')))].sort()
      const every = async () => {
        state.may_delete = ['staff_availability']; state.touched = []; const codes: number[] = []; let ask = uid(80)
        for (const yes of ['declined', 'approved']) {
          state.user = { id: 'u-mia' }; codes.push((await get(GETmine)).status, (await send(POSTmine, { specific_date: yes === 'approved' ? '2027-02-09' : '2027-02-16' })).status, (await week(3, 4)).status)
          state.user = { id: 'u-owner' }; const i = await get(GETrequests); codes.push(i.status); ask = i.body.rows.find((r: J) => r.kind === 'availability' && r.words.includes('every week'))?.id ?? ask
          codes.push((await send(PATCHavail, { status: yes }, ask)).status)
          codes.push((await send(POSTowner, { staff_member_id: MIA, day_of_week: 5, available: false })).status, (await send(POSTowner, { staff_member_id: MIA, specific_date: '2027-02-23' })).status)
        }
        await counts(); return codes
      }
      expect(await every()).toEqual([200, 201, 200, 200, 404, 200, 200, 200, 200, 200, 200, 404, 200, 200].map((c, n) => (n === 8 ? 201 : c))); expect(named()).toEqual(['eq status'])
      request(); state.touched = []; const after = await every(); expect(after.every(c => c < 300)).toBe(true); expect(named()).toEqual([...NEW].sort())
    })
    it('once it can: it waits, does not count, and a yes brings it in', async () => {
      request(); expect((await send(POSTmine, { specific_date: '2027-02-09' })).body.waiting).toBe(true); expect(await counts()).toEqual([2])
      state.user = { id: 'u-owner' }; const i = (await get(GETrequests)).body, a = i.rows.find((r: J) => r.kind === 'availability'); expect(a).toMatchObject({ staff_id: MIA, name: 'Mia Lee', shifts: 0 }); expect(a.words).toContain('can’t work Tue')
      expect((await send(PATCHavail, { status: 'approved' }, a.id)).status).toBe(200); expect(await counts()).toEqual([2, '2027-02-09']); expect((await send(PATCHavail, { status: 'declined' }, a.id)).status).toBe(409)
    })
    it('a repeating week is one request: yes replaces the old week, no leaves it, and becoming freer needs nobody', async () => {
      request(); state.may_delete = ['staff_availability']; const r = await week(3, 4)
      expect(r.status).toBe(200); expect(await counts()).toEqual([2]); expect((await get(GETmine)).body).toMatchObject({ week: 'waiting', availability: [{ day_of_week: 3 }, { day_of_week: 4 }] })
      state.user = { id: 'u-owner' }; const find = async () => (await get(GETrequests)).body.rows.filter((x: J) => x.kind === 'availability'), a = await find(); expect(a).toHaveLength(1); expect(a[0].words).toBe('can’t work every week on Wednesday, Thursday')
      expect((await send(PATCHavail, { status: 'declined' }, a[0].id)).status).toBe(200); expect(await counts()).toEqual([2]); state.user = { id: 'u-mia' }; expect((await get(GETmine)).body).toMatchObject({ week: 'declined', availability: [{ day_of_week: 2 }] })
      await week(5); state.user = { id: 'u-owner' }; expect((await send(PATCHavail, { status: 'approved' }, (await find())[0].id)).status).toBe(200); expect(await counts()).toEqual([5])
      state.user = { id: 'u-mia' }; expect((await week()).body.waiting).toBe(false); expect(await counts()).toEqual([])
    })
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
