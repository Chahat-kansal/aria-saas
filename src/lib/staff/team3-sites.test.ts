import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 10 — more than one site. A week belongs to one site; a person is one person at all of them; a worked hour counts
 * where it was worked, or says it does not know.
 * MUTATION CHECK (RUN-TEAM-3.md): dropping the site check on save, ignoring the other site's roster, and putting unknown hours
 * on the first site, each turned a test red.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))

import { reset, rowsOf } from './team3-fake-db'
import { scheduleWeek } from './scheduler'
import { checkRoster } from './roster-check'
import { getOwnShifts } from './portal'
import { fillOpenShift, openShiftRows } from './shift-requests-store'
import { siteFor, siteWeek } from './sites'
import { runClock } from './time-clock'
import { GET as rosterGet, POST as rosterPost } from '@/app/api/staff/roster/route'
import { POST as checkPost } from '@/app/api/staff/roster/check/route'
import { GET, POST } from '@/app/api/staff/sites/route'

const SAM = '22222222-2222-4222-8222-222222222222', MIA = '33333333-3333-4333-8333-333333333333', WEEK = '2026-12-14'
type J = Record<string, any>
const shift = (id: string, who: string, day: string, a: string, b: string, x: J = {}) => ({ id, staff_member_id: who, staff_name: who === SAM ? 'Sam Ortiz' : 'Mia Chen', start_time: `${day}T${a}:00`, end_time: `${day}T${b}:00`, break_minutes: 0, hours: 4, cost_cents: 14000, role: null, status: 'published', ...x })
const roster = (outlet: string, published: boolean, shifts: unknown[]) => ({ id: 'r-' + outlet, business_id: 'b1', outlet_id: outlet, week_start: WEEK, published, status: published ? 'published' : 'draft', shifts, updated_at: 'x' })
const sheet = (id: string, who: string, from: string, to: string, outlet: string | null = null) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: who === SAM ? 'Sam Ortiz' : 'Mia Chen', clock_in: from, clock_out: to, break_minutes: 0, break_type: null, hours_worked: null, pay_rate_cents: 3500, approved: true, allowances: [], outlet_id: outlet })
const send = async (f: (r: Request) => Promise<Response> | Response, b: J) => { const r = await f(new Request('http://t', { method: 'POST', body: JSON.stringify(b) })); return { status: r.status, j: await r.json() as J } }
const get = async (q = '') => await (await rosterGet(new Request('http://t?week_start=' + WEEK + q))).json() as J

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T01:00:00Z'), toFake: ['Date'] })
  const p = { business_id: 'b1', status: 'active', end_date: null, position: 'Barista', employment_type: 'casual', pay_rate_cents: 3500, portal_enabled: true, updated_at: 'x' }
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip', industry: 'cafe' }],
    pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Fitzroy', is_default: true, is_active: true }, { id: 'o2', business_id: 'b1', name: 'Carlton', is_default: false, is_active: true }, { id: 'other', business_id: 'b2', name: 'Not ours', is_default: true, is_active: true }],
    staff_members: [{ ...p, id: SAM, first_name: 'Sam', last_name: 'Ortiz', custom_fields: { hr: { home_outlet: 'o1' } } }, { ...p, id: MIA, first_name: 'Mia', last_name: 'Chen', custom_fields: {} }],
    pos_rosters: [roster('o1', true, [shift('a', SAM, '2026-12-14', '07:00', '11:00')]), roster('o2', true, [shift('b', SAM, '2026-12-15', '07:00', '11:00'), shift('c', MIA, '2026-12-15', '09:00', '13:00')])],
    pos_timesheets: [], pos_sales: [], staff_shifts: [], staff_documents: [], staff_leave: [], staff_availability: [],
  })
})

describe('each site has its own week', () => {
  it('opens and saves the site asked for and leaves the other alone', async () => {
    expect((await get('&outlet_id=o2')).shifts.map((s: J) => s.id)).toEqual(['b', 'c']); expect((await get('&outlet_id=o1')).shifts.map((s: J) => s.id)).toEqual(['a'])
    expect((await get()).sites.map((s: J) => s.name)).toEqual(['Fitzroy', 'Carlton'])
    expect((await send(rosterPost, { week_start: WEEK, outlet_id: 'o2', status: 'draft', hide: true /* TEAM-5: without it a published week is left showing */, /* TEAM-7: a save that takes a shift off says what it loaded (`base`), as the page now does; without it the save is refused, see roster-save-guard.test.ts */ base: [shift('b', SAM, '2026-12-15', '07:00', '11:00'), shift('c', MIA, '2026-12-15', '09:00', '13:00')], shifts: [shift('c', MIA, '2026-12-15', '09:00', '13:00')] })).status).toBe(200)
    expect((rowsOf('pos_rosters')[0].shifts as J[]).map(s => s.id)).toEqual(['a']); expect((rowsOf('pos_rosters')[1].shifts as J[]).filter(s => s.id && !s.removed_at).map(s => s.id)).toEqual(['c'])
  })
  it('refuses another business’s site everywhere it can be sent', async () => {
    expect((await rosterGet(new Request(`http://t?week_start=${WEEK}&outlet_id=other`))).status).toBe(404)
    expect((await send(rosterPost, { week_start: WEEK, outlet_id: 'other', shifts: [] })).status).toBe(404); expect((await send(checkPost, { week_start: WEEK, outlet_id: 'other', shifts: [] })).status).toBe(404)
    expect((await send(POST, { action: 'budget', outlet_id: 'other', cents: 100 })).status).toBe(404); expect((await send(POST, { action: 'person', staff_member_id: SAM, home: 'other', also: [] })).status).toBe(404)
    expect(rowsOf('pos_rosters')).toHaveLength(2)
  })
  it('shows no picker with one site', async () => { rowsOf('pos_outlets')[1].is_active = false; expect((await get()).sites).toEqual([]) })
})

describe('one person across sites', () => {
  const people = [{ id: SAM, name: 'Sam', employment_type: 'full_time', date_of_birth: null }], base = { weekStart: WEEK, today: '2026-12-01', people, awards: ['restaurant' as const], published: false }
  const away = (day: string, a: string, b: string, published = true) => ({ id: 'x' + day, staff_member_id: SAM, start_time: `${day}T${a}`, end_time: `${day}T${b}`, break_minutes: 30, site: 'Carlton', published })
  it('two places at once, and a short night between sites', () => {
    const t = checkRoster({ ...base, shifts: [{ id: 's', staff_member_id: SAM, start_time: '2026-12-15T07:00', end_time: '2026-12-15T12:00', break_minutes: 0 }], elsewhere: [away('2026-12-15', '10:00', '14:00'), away('2026-12-14', '18:00', '23:00')] })
    expect(t.find(b => b.kind === 'two_places')).toMatchObject({ level: 'breach', text: expect.stringContaining('also down for Carlton') }); expect(t.some(b => b.kind === 'rest')).toBe(true)
    expect(checkRoster({ ...base, shifts: [{ id: 's', staff_member_id: SAM, start_time: '2026-12-15T07:00', end_time: '2026-12-15T12:00', break_minutes: 0 }], elsewhere: [away('2026-12-15', '10:00', '14:00', false)] }).find(b => b.kind === 'two_places')).toMatchObject({ level: 'check', text: expect.stringContaining('a draft there') })
  })
  it('counts hours at both sites towards 38, once each', () => {
    const here = ['14', '16', '18'].map(d => ({ id: 'h' + d, staff_member_id: SAM, start_time: `2026-12-${d}T08:00`, end_time: `2026-12-${d}T16:30`, break_minutes: 30 })), there = ['15', '17'].map(d => away('2026-12-' + d, '08:00', '16:30'))
    expect(checkRoster({ ...base, shifts: here }).some(b => b.kind === 'week_hours')).toBe(false)
    const w = checkRoster({ ...base, shifts: here, elsewhere: there }).filter(b => b.kind === 'week_hours'); expect(w).toHaveLength(1); expect(w[0].text).toContain('40 hours')
  })
  it('the roster page is told, from the other site’s saved week', async () => {
    const r = await send(checkPost, { week_start: WEEK, outlet_id: 'o1', shifts: [shift('new', MIA, '2026-12-15', '10:00', '14:00')] })
    expect(r.j.breaches.find((b: J) => b.kind === 'two_places').text).toContain('Mia Chen is also down for Carlton')
  })
})

describe('where a worked hour counts', () => {
  const sites = [{ id: 'o1', name: 'F', is_default: true }, { id: 'o2', name: 'C', is_default: false }]
  it('the clock, then the roster, then where they usually work, else not known', () => {
    const pub = [{ staff_member_id: SAM, start_time: '2026-12-15T07:00', outlet_id: 'o2' }], s = (outlet_id: string | null, wall = '2026-12-15T07:05') => ({ outlet_id, staff_member_id: SAM, wall })
    expect(siteFor(s('o1'), pub, null, sites)).toEqual({ id: 'o1', how: 'clock' }); expect(siteFor(s(null), pub, 'o1', sites)).toEqual({ id: 'o2', how: 'roster' })
    expect(siteFor(s(null), [], 'o1', sites)).toEqual({ id: 'o1', how: 'usual' }); expect(siteFor(s(null), [], null, sites)).toBeNull(); expect(siteFor(s('gone'), [], null, sites)).toBeNull(); expect(siteFor(s(null), [], null, [sites[0]])).toEqual({ id: 'o1', how: 'only' })
  })
  it('splits the week’s wages and sales, names who is helping out, and keeps what it cannot place apart', async () => {
    rowsOf('pos_rosters')[1].shifts = [shift('b', SAM, '2026-12-15', '07:00', '11:00')]
    rowsOf('pos_timesheets').push(sheet('t1', SAM, '2026-12-13T20:00:00Z', '2026-12-14T00:00:00Z'), sheet('t2', SAM, '2026-12-14T20:00:00Z', '2026-12-15T00:00:00Z'), sheet('t3', MIA, '2026-12-14T22:00:00Z', '2026-12-15T01:00:00Z'))
    rowsOf('pos_sales').push({ id: 's1', business_id: 'b1', status: 'completed', total_amount: 500, outlet_id: 'o1', created_at: '2026-12-14T21:00:00Z' }, { id: 's2', business_id: 'b1', status: 'completed', total_amount: 90, outlet_id: null, created_at: '2026-12-14T21:00:00Z' })
    await send(POST, { action: 'budget', outlet_id: 'o1', cents: 10000 }); await send(POST, { action: 'budget', outlet_id: 'o2', cents: 90000 })
    const w = (await siteWeek('b1', WEEK)).sites
    expect(w.map(x => [x.name, x.rostered_hours, x.worked_hours, x.sales_cents, x.budget_cents])).toEqual([['Fitzroy', 4, 4, 50000, 10000], ['Carlton', 4, 4, null, 90000], ['No site on record', 0, 3, 9000, null]])
    expect(w[1].lent).toEqual([{ name: 'Sam Ortiz', hours: 4 }]); expect(w[0].worked_cents).toBeGreaterThan(0)
  })
  it('a clock-in keeps the site of the shift it is for, and still works when that cannot be read', async () => {
    vi.setSystemTime(new Date('2026-12-14T20:02:00Z'))
    const r = await runClock({ business_id: 'b1', staff_member_id: SAM }, { action: 'in' }); expect(r.ok).toBe(true); expect(rowsOf('pos_timesheets')[0].outlet_id).toBe('o2')
    vi.setSystemTime(new Date('2026-12-18T20:02:00Z')); expect((await runClock({ business_id: 'b1', staff_member_id: MIA }, { action: 'in' })).ok).toBe(true); expect(rowsOf('pos_timesheets')[1].outlet_id).toBeUndefined()
  })
})

describe('everything else that has to know', () => {
  it('a new draft does not take someone already working at the other site, and does not count them as cover here', () => {
    const base = { weekStart: '2026-12-14', timezone: 'Australia/Melbourne', state: 'VIC' as const, awards: ['restaurant' as const], staff: [{ id: SAM, name: 'Sam' }], hours: [{ day_of_week: 1, open_time: '08:00', close_time: '14:00', is_closed: false }] as never, unavailable: [], leave: [], sales: { byDowHour: {}, tradedDays: {} }, minCover: 1 }
    const busy = [{ staff_member_id: SAM, start_time: '2026-12-14T08:00', end_time: '2026-12-14T14:00' }]
    expect(scheduleWeek(base).shifts).toHaveLength(1)
    const w = scheduleWeek({ ...base, away: busy }); expect(w.shifts).toHaveLength(0); expect(w.gaps).toMatchObject([{ date: '2026-12-14', nobody: true }])
    expect(scheduleWeek({ ...base, booked: busy }).gaps).toHaveLength(0)
  })
  it('an open shift goes onto its own site’s roster when it is filled', async () => {
    const o = await openShiftRows('b1', [{ date: '2026-12-17', start: '09:00', end: '13:00', break_minutes: 0, role: null, notes: null, outlet_id: 'o2' }]); if (!o.ok) throw new Error(o.error)
    expect((await fillOpenShift('b1', o.ids[0], MIA, true)).ok).toBe(true)
    expect((rowsOf('pos_rosters')[1].shifts as J[]).some(s => s.id === o.ids[0])).toBe(true); expect((rowsOf('pos_rosters')[0].shifts as J[])).toHaveLength(1)
  })
  it('staff see which site, and only when there is more than one', async () => {
    expect((await getOwnShifts(SAM, 'b1')).map(s => s.site_name)).toEqual(['Fitzroy', 'Carlton']); rowsOf('pos_outlets')[1].is_active = false; expect((await getOwnShifts(SAM, 'b1'))[0].site_name).toBeUndefined()
  })
  it('keeps where someone works beside everything else on their record', async () => {
    rowsOf('staff_members')[1].custom_fields = { hr: { week_hours: 20 }, notices: { quiet: 'x' } }
    await send(POST, { action: 'person', staff_member_id: MIA, home: 'o2', also: ['o1', 'o2'] })
    expect(rowsOf('staff_members')[1].custom_fields).toEqual({ hr: { week_hours: 20, home_outlet: 'o2', outlets: ['o1'] }, notices: { quiet: 'x' } })
    expect((await (await GET(new Request('http://t'))).json() as J).people.find((p: J) => p.id === MIA)).toMatchObject({ home: 'o2', also: ['o1'] })
  })
})
