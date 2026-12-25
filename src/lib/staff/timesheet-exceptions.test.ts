import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-7 (bars 21, 22, 23) — exceptions as one row per person, and the timecard, through the real routes against the fake
 * database that refuses what production refuses.
 *
 * MUTATION CHECKS (each run, each went red; counts in the TEAM-7 report 3):
 *   E1 checkSheet: no long-break issue                                              → "a break longer than the rostered one…"
 *   E2 loader: a shift that has not finished yet counts as never clocked in          → "rostered and never clocked in…"
 *   E3 loader: approved leave does not excuse a shift                                → "rostered and never clocked in…"
 *   E4 loader: a clocked shift still counts as never clocked in                      → "rostered and never clocked in…"
 *   E5 exceptionRows: one row per timesheet again                                    → "one row per person…"
 *   E6 flag minutes: late minutes not given                                          → "one row per person…"
 *   E7 edit route: the reason is not kept                                            → "a fix keeps its reason…"
 *   E8 timecard route: pay not blanked for a manager who may not see it              → "a manager who may not see pay…"
 *   E9 timecard: a manager's own timesheet is not locked                             → "a manager who may not see pay…"
 *   E10 timecard: leave left off the day                                             → "the timecard: seven days…"
 *   E12 sortRows: the direction is ignored                                           → "the laptop table…"
 *   E11 history: a time written two ways is called a change                          → "a time written two ways…" (stayed GREEN against the first test: the fake database
 *       writes times one way only. The test above it was added, and E11 now goes red.)
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))

import { reset, rowsOf, state } from './team3-fake-db'
import { checkSheet, type Checked, type PayContext, type SheetIn } from './timesheet-check'
import { amountWords, exceptionRows, matchesName } from './timesheet-exceptions'
import { mergeLines, type Timecard } from './timesheet-card'
import { GET as reviewGet } from '@/app/api/staff/timesheets/review/route'
import { GET as cardGet } from '@/app/api/staff/timesheets/timecard/route'
import { PATCH as sheetPatch } from '@/app/api/staff/timesheets/[id]/route'
import { POST as sheetPost } from '@/app/api/staff/timesheets/route'

type H = (req: Request, ctx?: unknown) => Promise<Response>
const call = async (h: unknown, method: string, url: string, body?: unknown, ctx?: unknown) => {
  const res = await (h as H)(new Request('http://t' + url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), ctx)
  return { status: res.status, json: await res.json() as Record<string, unknown> }
}
// Week of Mon 14 Dec 2026. Melbourne is UTC+11.
const at = (day: number, hhmm: string) => new Date(Date.UTC(2026, 11, day, Number(hhmm.slice(0, 2)) - 11, Number(hhmm.slice(3)))).toISOString()
const WEEK = '2026-12-14'
const ID = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const SAM = ID(1), KIT = ID(2), LEE = ID(3), ANA = ID(4)
const person = (id: string, first: string, last: string, over: Record<string, unknown> = {}) => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: last, position: 'Barista', status: 'active', end_date: null, employment_type: 'casual', pay_type: 'hourly', pay_rate_cents: 3500, pay_frequency: 'weekly', custom_fields: {}, portal_enabled: false, department: 'Front', ...over })
const sheet = (id: string, who: string, name: string, d: number, from: string, to: string | null, brk = 30, over: Record<string, unknown> = {}) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: name, clock_in: at(d, from), clock_out: to ? at(d, to) : null, break_minutes: brk, break_type: 'unpaid', hours_worked: null, pay_rate_cents: 3500, total_pay_cents: 0, approved: false, status: to ? 'pending' : 'active', allowances: [], updated_at: '2026-12-20T00:00:00Z', ...over })
const shift = (id: string, who: string, name: string, d: number, from: string, to: string, brk = 30) => ({ id, staff_member_id: who, staff_name: name, start_time: `2026-12-${d}T${from}:00`, end_time: `2026-12-${d}T${to}:00`, role: 'Barista', hours: 0, break_minutes: brk })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T01:00:00Z'))   // the Tuesday after
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Sip Cafe', industry: 'liquor store', business_state: 'VIC', timezone: 'Australia/Melbourne' }],
    staff_members: [person(SAM, 'Sam', 'Ortiz'), person(KIT, 'Kit', 'Lane', { employment_type: 'full_time', pay_rate_cents: 3000 }), person(LEE, 'Lee', 'Marsh'), person(ANA, 'Ana', 'Bell')],
    pos_rosters: [{ id: 'r1', business_id: 'b1', outlet_id: null, week_start: WEEK, published: true, status: 'published', shifts: [
      shift('h1', SAM, 'Sam Ortiz', 14, '09:00', '15:00'), shift('h2', SAM, 'Sam Ortiz', 15, '09:00', '15:00'), shift('h3', SAM, 'Sam Ortiz', 16, '09:00', '15:00'),
      shift('h4', KIT, 'Kit Lane', 14, '09:00', '17:00'), shift('h5', KIT, 'Kit Lane', 15, '09:00', '17:00'),
      shift('h6', LEE, 'Lee Marsh', 14, '10:00', '14:00', 0),          // never clocked in
      shift('h7', ANA, 'Ana Bell', 16, '10:00', '14:00', 0),          // on approved leave that day
    ] }],
    pos_timesheets: [
      sheet('s1', SAM, 'Sam Ortiz', 14, '09:20', '15:00'),             // 20 min late
      sheet('s2', SAM, 'Sam Ortiz', 15, '09:00', '15:00', 70),         // 70 min break on a 30 min one
      sheet('s3', SAM, 'Sam Ortiz', 16, '09:00', null),                // never clocked out
      sheet('k1', KIT, 'Kit Lane', 14, '09:00', '17:00'),              // clean
      sheet('k2', KIT, 'Kit Lane', 15, '09:00', '17:00'),              // clean
    ],
    staff_leave: [{ id: 'lv1', business_id: 'b1', staff_id: ANA, leave_type: 'annual', start_date: '2026-12-16', end_date: '2026-12-16', days_taken: 1, status: 'approved', notes: null }],
    staff_leave_balances: [],
  })
})
const review = async () => (await call(reviewGet, 'GET', '/x?week_start=' + WEEK)).json as { sheets: Checked[]; look: string[]; clean: string[]; absent: Array<{ staff_member_id: string; name: string; date: string; planned: string }> }
const rows = async () => { const r = await review(); return exceptionRows(r.look.map(id => r.sheets.find(s => s.id === id)!), r.absent) }

describe('exceptions: one row per person, in words, with the amount', () => {
  it('a break longer than the rostered one is said, with how long and how much over; a break inside the grace is not', () => {
    const MEL: PayContext = { awards: ['retail'], state: 'VIC', timezone: 'Australia/Melbourne' }
    const plan = { start_time: '2026-12-15T09:00:00', end_time: '2026-12-15T15:00:00', break_minutes: 30, role: null }
    const s = (brk: number): SheetIn => ({ id: 't', staff_member_id: 'x', staff_name: 'X', clock_in: at(15, '09:00'), clock_out: at(15, '15:00'), break_minutes: brk, break_type: 'unpaid', pay_rate_cents: 3500, approved: false })
    const long = checkSheet(s(70), plan, true, 'casual', MEL, '2026-12-22T01:00:00Z')
    expect(long.issues).toEqual([{ kind: 'long_break', text: 'Took a 70 min break on a 30 min one: 40 min over.' }])
    expect(long).toMatchObject({ clean: false, break_min: 70, planned_break_min: 30 })
    expect(checkSheet(s(35), plan, true, 'casual', MEL, '2026-12-22T01:00:00Z').issues).toEqual([])
    expect(checkSheet(s(70), { ...plan, break_minutes: 0 }, true, 'casual', MEL, '2026-12-22T01:00:00Z').issues.map(i => i.kind)).not.toContain('long_break')
    expect(checkSheet(s(70), null, false, 'casual', MEL, '2026-12-22T01:00:00Z').planned_break_min).toBeNull()
  })

  it('rostered and never clocked in: a finished published shift with no clock-in, unless on approved leave or still to come', async () => {
    expect((await review()).absent).toEqual([{ staff_member_id: LEE, name: 'Lee Marsh', area: 'Front', date: '2026-12-14', planned: '10:00–14:00', shift_id: 'h6' }])
    // Sam clocked in for every shift; Ana was on approved leave. Take the leave away and she is listed too.
    rowsOf('staff_leave').length = 0
    expect((await review()).absent.map(a => a.name).sort()).toEqual(['Ana Bell', 'Lee Marsh'])
    // A shift that has not finished yet is not a missed one.
    vi.setSystemTime(new Date(at(14, '12:00')))
    expect((await review()).absent).toEqual([])
  })

  it('one row per person, every flag with its day and its minutes, and nobody who has nothing wrong', async () => {
    const r = await rows()
    expect(r.map(x => x.name)).toEqual(['Lee Marsh', 'Sam Ortiz'])
    expect(r[1].flags.map(f => [f.kind, f.date, f.minutes, f.over_minutes ?? null])).toEqual([['late-in', '2026-12-14', 20, null], ['long-break', '2026-12-15', 70, 40], ['missed-clock-out', '2026-12-16', null, null]])
    expect(r[1].flags.map(f => f.text)).toEqual(['Started 20 min late (rostered 09:00).', 'Took a 70 min break on a 30 min one: 40 min over.', 'Never clocked out. Add the finish time.'])
    expect(r[1].flags[2].suggested_finish).toBe('15:00')
    expect(r[1].sheets.map(s => s.id)).toEqual(['s1', 's2', 's3'])
    expect(r[0].flags).toEqual([{ kind: 'never-clocked-in', date: '2026-12-14', minutes: null, sheet_id: null, text: 'Rostered 10:00–14:00 and never clocked in.' }])
    expect(amountWords(r[1].flags[0])).toBe('20 min')
    expect(amountWords(r[0].flags[0])).toBe('')
  })

  it('the laptop table: one line per person and day, sorted by any heading, a person still one row', async () => {
    const { linesOf, sortRows } = await import('./timesheet-exceptions')
    const r = await rows(), sam = r.find(x => x.name === 'Sam Ortiz')!
    expect(sam.area).toBe('Front')
    expect(linesOf(sam).map(l => [l.date, l.rostered, l.clocked, l.flags.map(f => f.kind)])).toEqual([
      ['2026-12-14', '09:00–15:00', '09:20–15:00', ['late-in']], ['2026-12-15', '09:00–15:00', '09:00–15:00', ['long-break']], ['2026-12-16', '09:00–15:00', '09:00–?', ['missed-clock-out']],
    ])
    expect(linesOf(r[0])[0]).toMatchObject({ rostered: '10:00–14:00', clocked: null, pay_cents: null, sheet: null })
    expect(sortRows(r, 'name', 'up').map(x => x.row.name)).toEqual(['Lee Marsh', 'Sam Ortiz'])
    expect(sortRows(r, 'name', 'down').map(x => x.row.name)).toEqual(['Sam Ortiz', 'Lee Marsh'])
    // By what is wrong: "late-in" sorts before "never-clocked-in", so Sam's row leads, and Sam's own lines are in that order.
    const byWrong = sortRows(r, 'wrong', 'up')
    expect(byWrong.map(x => x.row.name)).toEqual(['Sam Ortiz', 'Lee Marsh'])
    expect(byWrong[0].lines.map(l => l.flags[0].kind)).toEqual(['late-in', 'long-break', 'missed-clock-out'])
    expect(sortRows(r, 'day', 'down')[0].lines.map(l => l.date)).toEqual(['2026-12-16', '2026-12-15', '2026-12-14'])
    expect(sortRows(r, 'dollars', 'down')[0].row.name).toBe('Sam Ortiz')   // Lee has no dollars: there is no timesheet
  })

  it('search by name: every word typed must be in the name', () => {
    expect(['sam', 'SAM or', 'ortiz sam', 'x', ''].map(q => matchesName('Sam Ortiz', q))).toEqual([true, true, true, false, true])
  })

  it('a check kind with no contract name is kept on the row as a note, not dropped', () => {
    const k = { id: 'q', staff_member_id: SAM, name: 'Sam Ortiz', date: '2026-12-14', from: '09:00', to: '15:00', hours: 6, pay_cents: 1, pay_flags: [], planned: null, from_phone: false, approved: false, clean: false, running: false, issues: [{ kind: 'finish_entered_later' as const, text: 'Forgot to clock out and typed the finish time later.' }] }
    const r = exceptionRows([k], [])
    expect(r[0].flags).toEqual([])
    expect(r[0].notes).toEqual([{ kind: 'finish_entered_later', date: '2026-12-14', text: 'Forgot to clock out and typed the finish time later.', sheet_id: 'q' }])
  })

  it('a fix keeps its reason beside what changed, and a time that did not move is not called a change', async () => {
    const res = await call(sheetPatch, 'PATCH', '/x', { clock_in: '2026-12-16T09:00:00', clock_out: '2026-12-16T15:00:00', reason: 'Forgot to clock out' }, { params: { id: 's3' } })
    expect(res.status).toBe(200)
    const stored = rowsOf('pos_timesheets').find(t => t.id === 's3')!
    expect((stored.allowances as Array<{ type: string; why?: string }>).at(-1)).toMatchObject({ type: 'edit', why: 'Forgot to clock out' })
    const s3 = (await review()).sheets.find(s => s.id === 's3')!
    expect(s3.history).toEqual(['The owner changed finish none to 15:00 on 22/12/2026. Why: Forgot to clock out'])
    expect(s3.issues.map(i => i.kind)).not.toContain('no_clock_out')
    // With no reason sent (an older screen), the change is still saved and the history says what changed.
    await call(sheetPatch, 'PATCH', '/x', { break_minutes: 45 }, { params: { id: 's1' } })
    expect((await review()).sheets.find(s => s.id === 's1')!.history).toEqual(['The owner changed break 30 to 45 min on 22/12/2026.'])
  })

  it('a time written two ways is the same time: only what really moved is in the history line', async () => {
    const { historyLines } = await import('./timesheet-check-load')
    // The database hands a stored time back as "+00:00" and the edit route writes "Z"; and the clock keeps seconds, the form does not. The finish still reads 14:15.
    const e = { type: 'edit', at: '2026-12-22T01:00:00Z', was: { clock_in: '2026-12-14T19:18:00+00:00', clock_out: '2026-12-15T03:15:27+00:00', break_minutes: 30 }, now: { clock_in: '2026-12-14T22:00:00.000Z', clock_out: '2026-12-15T03:15:00.000Z', break_minutes: 30 }, why: 'Clock was slow' }
    expect(historyLines([e], 'Australia/Melbourne')).toEqual(['The owner changed start 06:18 to 09:00 on 22/12/2026. Why: Clock was slow'])
    // (Found in the browser on the 35-person shop: it used to add "finish 14:15 to 14:15".)
  })

  it('hours added by hand say so in their own history, with the reason', async () => {
    const res = await call(sheetPost, 'POST', '/x', { staff_member_id: LEE, clock_in: '2026-12-14T10:00:00', clock_out: '2026-12-14T14:00:00', break_minutes: 0, reason: 'The clock was down' })
    expect(res.status).toBe(201)
    const r = await review()
    expect(r.absent).toEqual([])
    expect(r.sheets.find(s => s.staff_member_id === LEE)!.history).toEqual(['The owner added this by hand on 22/12/2026. Why: The clock was down'])
  })
})

describe('the timecard', () => {
  const card = async (who: string) => (await call(cardGet, 'GET', `/x?week_start=${WEEK}&staff=${who}`))
  it('the timecard: seven days, rostered beside clocked, the day total, pay by type, leave, and who is before and after', async () => {
    const res = await card(SAM), c = res.json as unknown as Timecard
    expect(res.status).toBe(200)
    expect(c).toMatchObject({ staff: { id: SAM, name: 'Sam Ortiz' }, from: '2026-12-14', to: '2026-12-20', sees_pay: true, state: 'waiting', prev: { id: LEE, name: 'Lee Marsh' }, next: null })
    expect(c.days.map(d => d.day)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
    expect(c.days[0]).toMatchObject({ rostered: [{ start: '09:00', end: '15:00', break_min: 30 }], total_hours: 5.17 })
    expect(c.days[0].sheets[0]).toMatchObject({ id: 's1', in: '09:20', out: '15:00', break_min: 30, locked_why: null, issues: ['Started 20 min late (rostered 09:00).'] })
    expect(c.days[2].sheets[0]).toMatchObject({ out: null, hours: null })
    expect(c.days[3]).toMatchObject({ rostered: [], sheets: [], lines: [], total_hours: 0 })
    // Each day's lines add up to that day's pay, and the week's lines to the week (engine self-consistency).
    for (const d of c.days) for (const s of d.sheets) if (s.pay_cents != null) expect(s.lines.reduce((t, l) => t + (l.pay_cents ?? 0), 0)).toBe(s.pay_cents)
    expect(c.totals.reduce((t, l) => t + (l.pay_cents ?? 0), 0)).toBe(c.days.flatMap(d => d.sheets).reduce((t, s) => t + (s.pay_cents ?? 0), 0))
    expect(c.totals.map(l => l.type)).toEqual(['ordinary'])
    // Leave shows on its day, with hours unknown said as unknown, never a made-up figure.
    const ana = (await card(ANA)).json as unknown as Timecard
    expect(ana.days[2].leave).toEqual([{ id: 'lv1', leave_type: 'annual', status: 'approved', hours: null, part: null }])
    expect(ana.days[2].lines).toEqual([{ type: 'leave', hours: null, pay_rate_cents: null, pay_cents: null, reason: 'Annual leave: not paid, because casual staff do not get paid leave.' }])
    expect(ana.days[2].rostered).toEqual([{ start: '10:00', end: '14:00', break_min: 0, role: 'Barista' }])
  })

  it('paid leave for a full-timer with a day length is hours and dollars; an approved timesheet says why it cannot be changed', async () => {
    Object.assign(rowsOf('staff_members').find(m => m.id === KIT)!, { custom_fields: { hr: { day_hours: 7.6, week_hours: 38 } } })
    rowsOf('staff_leave').push({ id: 'lv2', business_id: 'b1', staff_id: KIT, leave_type: 'annual', start_date: '2026-12-17', end_date: '2026-12-18', days_taken: 2, status: 'approved', notes: null })
    rowsOf('pos_timesheets').find(t => t.id === 'k1')!.approved = true
    const c = (await card(KIT)).json as unknown as Timecard
    expect(c.days[3].lines).toEqual([{ type: 'leave', hours: 7.6, pay_rate_cents: 3000, pay_cents: 22800, reason: 'Annual leave, approved: paid at the base rate.' }])
    expect(c.totals.find(l => l.type === 'leave')).toMatchObject({ hours: 15.2, pay_cents: 45600 })
    expect(c.days[0].sheets[0].locked_why).toBe('Approved, so it cannot be changed here.')
    expect(c.clean_ids).toEqual(['k2'])
  })

  it('a manager who may not see pay gets every hour and no dollar, and cannot change their own timesheet', async () => {
    Object.assign(rowsOf('staff_members').find(m => m.id === KIT)!, { user_id: 'u-kit', portal_enabled: true, custom_fields: { hr: { permissions: ['approve_timesheets'] } } })
    state.user = { id: 'u-kit' }
    const sam = (await card(SAM)).json as unknown as Timecard
    expect(sam.sees_pay).toBe(false)
    expect(sam.total_hours).toBeGreaterThan(0)
    expect(sam.pay_cents).toBeNull()
    expect(sam.days.flatMap(d => d.lines)).not.toEqual([])
    for (const l of [...sam.totals, ...sam.days.flatMap(d => d.lines), ...sam.days.flatMap(d => d.sheets.flatMap(s => s.lines))]) { expect(l.pay_cents).toBeNull(); expect(l.pay_rate_cents).toBeNull(); expect(l.hours).not.toBeNull() }
    expect(sam.days.flatMap(d => d.sheets).every(s => s.pay_cents === null && s.locked_why === null)).toBe(true)
    const own = (await card(KIT)).json as unknown as Timecard
    expect(own.days[0].sheets[0].locked_why).toBe('This is your own timesheet: the owner changes it.')
    // Someone with no right to approve timesheets is refused; an unknown person is not found.
    Object.assign(rowsOf('staff_members').find(m => m.id === KIT)!, { custom_fields: { hr: { permissions: [] } } })
    expect((await card(SAM)).status).toBeGreaterThanOrEqual(400)
    state.user = { id: 'u-owner' }
    expect((await card(ID(99))).status).toBe(404)
    expect((await call(cardGet, 'GET', '/x?staff=' + SAM)).status).toBe(400)
  })

  it('putting lines together: same type and rate add up; an unknown part leaves the sum unknown', () => {
    const l = (type: string, hours: number | null, rate: number | null, cents: number | null) => ({ type, hours, pay_rate_cents: rate, pay_cents: cents, reason: type })
    expect(mergeLines([l('overtime', 1, 5000, 5000), l('ordinary', 4, 3000, 12000), l('ordinary', 2, 3000, 6000), l('ordinary', 1, 3300, 3300)]).map(x => [x.type, x.hours, x.pay_cents])).toEqual([['ordinary', 1, 3300], ['ordinary', 6, 18000], ['overtime', 1, 5000]])
    expect(mergeLines([l('ordinary', 4, null, null), l('ordinary', 2, null, null)])[0]).toMatchObject({ hours: 6, pay_cents: null })
    expect(mergeLines([l('leave', null, 3000, null), l('leave', 7.6, 3000, 22800)])[0]).toMatchObject({ hours: null, pay_cents: null })
  })
})
