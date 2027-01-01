import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-1 — the whole path against a small in-memory database that refuses what the live one refuses: unknown columns on the
 * tables below, and the CHECK values of shift_swaps and staff_leave (both read from production, 23 Dec 2026).
 *
 * MUTATION CHECKS (each turned this file red, see RUN-TEAM-1.md): keep the browser's confirmations in carryAnswers; drop the
 * times comparison; skip whyNotFree in createRequest; drop the CAS on notes in answerRequest; skip "put the request back";
 * price worked hours at the base rate; treat a missing rate as $0; compare with an unpublished roster; let a missed clock-out stay "working".
 */
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ t: {} as Record<string, Record<string, unknown>[]>, n: 0, fail: null as null | ((table: string, op: string) => string | null) }))
const COLUMNS: Record<string, string[]> = {
  shift_swaps: ['id', 'business_id', 'requester_id', 'target_id', 'shift_date', 'status', 'notes', 'created_at'],
  staff_availability: ['id', 'business_id', 'staff_member_id', 'day_of_week', 'specific_date', 'unavailable_from', 'unavailable_until', 'reason', 'is_recurring', 'created_at'],
}
const CHECKS: Record<string, Record<string, string[]>> = {
  shift_swaps: { status: ['pending', 'approved', 'declined'] },
  staff_leave: { status: ['pending', 'approved', 'rejected', 'cancelled'], leave_type: ['annual', 'sick', 'personal', 'parental', 'long_service', 'unpaid', 'compassionate', 'other', 'accrual'] },
}
function from(table: string) {
  const tests: Array<(r: Row) => boolean> = []
  let op = 'select', payload: Row[] = [], max = Infinity
  const rows = () => (h.t[table] ??= [])
  const bad = (p: Row) => {
    for (const k of Object.keys(p)) if (COLUMNS[table] && !COLUMNS[table].includes(k)) return `column "${k}" of relation "${table}" does not exist`
    for (const [k, ok] of Object.entries(CHECKS[table] ?? {})) if (k in p && !ok.includes(String(p[k]))) return `violates check constraint "${table}_${k}_check"`
    return null
  }
  const run = () => {
    const why = h.fail?.(table, op) ?? (op === 'insert' || op === 'update' ? payload.map(bad).find(Boolean) : null)
    if (why) return { data: null, error: { message: why } }
    if (op === 'insert') { const add = payload.map(p => ({ id: `n${++h.n}`, created_at: new Date().toISOString(), ...p })); rows().push(...add); return { data: add.map(r => ({ ...r })), error: null } }
    const hit = rows().filter(r => tests.every(t => t(r)))
    if (op === 'update') hit.forEach(r => Object.assign(r, payload[0]))
    if (op === 'delete') h.t[table] = rows().filter(r => !hit.includes(r))
    return { data: hit.slice(0, max).map(r => ({ ...r })), error: null }
  }
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'not', 'range']) q[m] = () => q
  q.limit = (n: number) => { max = n; return q }
  q.eq = (k: string, v: unknown) => { tests.push(r => r[k] === v); return q }
  q.neq = (k: string, v: unknown) => { tests.push(r => r[k] !== v); return q }
  q.in = (k: string, v: unknown[]) => { tests.push(r => v.includes(r[k])); return q }
  q.is = (k: string, v: unknown) => { tests.push(r => (r[k] ?? null) === v); return q }
  q.or = (e: string) => { const parts = e.split(',').map(p => p.split('.')); tests.push(r => parts.some(([k, o, v]) => (o === 'is' ? (r[k] ?? null) === null : o === 'eq' ? String(r[k]) === v : String(r[k] ?? '9999') >= v))); return q }
  q.gte = (k: string, v: string) => { tests.push(r => String(r[k]) >= v); return q }
  q.lte = (k: string, v: string) => { tests.push(r => String(r[k]) <= v); return q }
  for (const m of ['insert', 'update', 'delete']) q[m] = (p?: Row | Row[]) => { op = m; payload = Array.isArray(p) ? p : [p ?? {}]; return q }
  q.maybeSingle = async () => { const r = run(); return r.error ? r : { data: r.data![0] ?? null, error: null } }
  q.single = q.maybeSingle
  q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no)
  return q
}
const db = { from, auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }
// Who may pass the owner gate is tested in lib/staff/team3-lock.test.ts; here the signed-in user is the owner.
vi.mock('@/lib/staff/team-actor', async orig => (await import('@/lib/staff/test-owner')).ownerGates(orig))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => from(t) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => db }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))

import { toldKey } from './roster-check'
import { applyAnswer, carryAnswers, peopleToTell } from './shift-answers'
import { usableShifts } from './roster-shape'
import { saveWeek } from './roster-store'
import type { ShiftEntry } from './roster'
import { whyNotFree } from './who-is-free'
import { answerRequest, createRequest, decideRequest, openShiftRows } from './shift-requests-store'
import { parseRequest, type RequestRow } from './shift-requests'
import { clockState, runClock } from './time-clock'
import { checkSheet, payFor, type SheetIn } from './timesheet-check'
import { balancesFrom } from './leave-balance'
import { leaveToShown, leaveToStored } from './leave-status'
import { labourWeek } from './attention'
import { whatChanged } from './portal-home'
import { currentDocs, expiryState } from './staff-docs'

const NOW = new Date('2026-12-23T01:00:00Z') // Wed 23 Dec, noon in Melbourne
const shift = (id: string, who: string, day: string, from = '09:00', to = '17:00', more: Partial<ShiftEntry> = {}): ShiftEntry => ({
  id, staff_member_id: who, staff_name: who, staff_color: '#000', outlet_id: 'o1', area_id: null, area_name: null, role: 'Barista', start_time: `${day}T${from}:00`, end_time: `${day}T${to}:00`,
  break_minutes: 30, hours: 7.5, cost_cents: 26250, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'published', ...more,
})
const staff = (id: string, more: Row = {}) => ({ id, business_id: 'b1', first_name: id, last_name: 'X', status: 'active', color: '#000', position: 'Barista', employment_type: 'casual', pay_rate_cents: 3500, pos_staff_id: null, ...more })
const week = (shifts: ShiftEntry[], published = true) => ({ id: 'r1', business_id: 'b1', outlet_id: 'o1', week_start: '2026-12-28', shifts, published, status: published ? 'published' : 'draft', updated_at: 'v1' })
const roster = () => usableShifts(h.t.pos_rosters[0].shifts, 'Australia/Melbourne').shifts
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  h.fail = null
  h.t = { staff_members: [staff('ana'), staff('ben'), staff('cat')], businesses: [{ id: 'b1', industry: 'restaurant', business_state: 'VIC' }], pos_outlets: [{ id: 'o1', business_id: 'b1', is_default: true, is_active: true }], pos_rosters: [week([shift('s1', 'ana', '2026-12-29'), shift('s2', 'ben', '2026-12-31')])] }
})

describe('an answer belongs to one person at one time', () => {
  const yes = shift('s1', 'ana', '2026-12-29', '09:00', '17:00', { confirmed_by_staff: true, answered_at: 'x' })
  it('survives the owner saving an older copy of the page', () => {
    expect(carryAnswers([yes], [shift('s1', 'ana', '2026-12-29')], { wasPublished: true, at: 'now' })[0].confirmed_by_staff).toBe(true)
  })
  it('is asked again when the time moves, and the old time is kept', () => {
    const [s] = carryAnswers([yes], [shift('s1', 'ana', '2026-12-29', '11:00')], { wasPublished: true, at: 'now' })
    expect(s).toMatchObject({ confirmed_by_staff: false, moved_from: { start: '2026-12-29T09:00:00' } })
  })
  it('does not come with a copied or invented shift, or pass to someone else', () => {
    expect(carryAnswers([yes], [{ ...yes, id: 'new' }], { wasPublished: true, at: 'now' })[0].confirmed_by_staff).toBe(false)
    expect(carryAnswers([yes], [{ ...yes, staff_member_id: 'ben' }], { wasPublished: true, at: 'now' })[0].confirmed_by_staff).toBe(false)
  })
  it("cannot be given for someone else's shift", () => {
    expect(applyAnswer([yes], 's1', 'ben', { kind: 'confirm' }, 'now')).toHaveProperty('error')
  })
  it('a decline replaces a yes, with the reason', () => {
    expect(applyAnswer([yes], 's1', 'ana', { kind: 'decline', reason: ' sick kid ' }, 'now')).toMatchObject([{ confirmed_by_staff: false, declined_at: 'now', decline_reason: 'sick kid' }])
  })
  it('publishing again tells only people whose shift is new or moved', () => {
    const told = [yes, shift('s2', 'ben', '2026-12-31')].map(s => ({ ...s, told: toldKey(s) }))
    expect([...peopleToTell(told)]).toEqual([])
    expect([...peopleToTell(carryAnswers(told, [told[0], shift('s2', 'ben', '2026-12-31', '10:00')], { wasPublished: true, at: '' }))]).toEqual(['ben'])
  })
  it('a removed published shift is remembered, not counted as unreadable', async () => {
    await saveWeek(db as never, { businessId: 'b1', weekStart: '2026-12-28', timezone: 'Australia/Melbourne', shifts: [shift('s2', 'ben', '2026-12-31')], totalHours: 1, totalCostCents: 1, status: 'published', replace: true })
    const raw = h.t.pos_rosters[0].shifts
    expect(raw).toHaveLength(2)
    expect(usableShifts(raw, null)).toMatchObject({ skipped: 0, shifts: [{ id: 's2' }] })
  })
})

describe('who is free', () => {
  const base = { shifts: [shift('s1', 'ana', '2026-12-29', '14:00', '22:00')], leave: [], unavailable: [] }
  it('says why not, or null', () => {
    expect(whyNotFree('ana', '2026-12-29T16:00:00', '2026-12-29T20:00:00', base)).toMatch(/already working 14:00/)
    expect(whyNotFree('ana', '2026-12-30T06:00:00', '2026-12-30T12:00:00', base)).toMatch(/10 hours off/)
    expect(whyNotFree('ana', '2026-12-30T09:00:00', '2026-12-30T12:00:00', base)).toBeNull()
    expect(whyNotFree('ben', '2026-12-29T16:00:00', '2026-12-29T20:00:00', { ...base, leave: [{ staff_id: 'ben', start_date: '2026-12-29', end_date: '2026-12-30', status: 'approved' }] })).toMatch(/on leave/)
    expect(whyNotFree('ben', '2026-12-29T16:00:00', '2026-12-29T20:00:00', { ...base, unavailable: [{ staff_member_id: 'ben', day_of_week: 2, unavailable_from: '15:00', unavailable_until: '18:00' }] })).toMatch(/15:00–18:00/)
  })
})

describe('swaps, offers and open shifts', () => {
  const req = (id: string) => parseRequest(h.t.shift_swaps.find(r => r.id === id) as unknown as RequestRow)!
  it('offer → colleague says yes → owner approves → the roster changes and is priced for the new person', async () => {
    h.t.staff_members[2].pay_rate_cents = 4000
    const r = await createRequest('b1', 'ana', { kind: 'offer', shift_id: 's1' }); if (!r.ok) throw new Error(r.error)
    expect(await decideRequest('b1', r.id, true)).toMatchObject({ ok: false }) // nobody has said yes
    expect((await answerRequest('b1', 'cat', r.id, 'yes')).ok).toBe(true)
    expect(roster()[0].staff_member_id).toBe('ana') // a colleague's yes moves nothing
    expect((await decideRequest('b1', r.id, true)).ok).toBe(true)
    expect(roster()[0]).toMatchObject({ staff_member_id: 'cat', confirmed_by_staff: true, cost_cents: 30000 })
    expect(await decideRequest('b1', r.id, true)).toMatchObject({ ok: false })
  })
  it('an offer to one person cannot be approved until that person says yes', async () => {
    const r = await createRequest('b1', 'ana', { kind: 'offer', shift_id: 's1', target_id: 'ben' }); if (!r.ok) throw new Error(r.error)
    expect(await decideRequest('b1', r.id, true)).toMatchObject({ ok: false })
    expect(roster()[0].staff_member_id).toBe('ana')
  })
  it('two people saying yes at once: one wins', async () => {
    const r = await createRequest('b1', 'ana', { kind: 'offer', shift_id: 's1' }); if (!r.ok) throw new Error(r.error)
    const both = await Promise.all([answerRequest('b1', 'ben', r.id, 'yes'), answerRequest('b1', 'cat', r.id, 'yes')])
    expect(both.filter(x => x.ok)).toHaveLength(1)
  })
  it('swap exchanges both shifts in one write', async () => {
    const r = await createRequest('b1', 'ana', { kind: 'swap', shift_id: 's1', their_shift_id: 's2' }); if (!r.ok) throw new Error(r.error)
    expect(await answerRequest('b1', 'cat', r.id, 'yes')).toMatchObject({ ok: false, status: 403 })
    expect((await answerRequest('b1', 'ben', r.id, 'yes')).ok).toBe(true)
    expect((await decideRequest('b1', r.id, true)).ok).toBe(true)
    expect(roster().map(s => [s.id, s.staff_member_id])).toEqual([['s1', 'ben'], ['s2', 'ana']])
  })
  it('claim an open shift: not while on leave, and filled only once', async () => {
    const o = await openShiftRows('b1', [{ date: '2026-12-30', start: '18:00', end: '22:00', break_minutes: 0, role: 'Barista', notes: null }]); if (!o.ok) throw new Error(o.error)
    expect(h.t.staff_shifts[0].start_time).toBe('2026-12-30T07:00:00.000Z') // 6 pm in Melbourne
    h.t.staff_leave = [{ id: 'l1', business_id: 'b1', staff_id: 'cat', start_date: '2026-12-30', end_date: '2026-12-30', leave_type: 'annual', status: 'approved' }]
    expect(await createRequest('b1', 'cat', { kind: 'claim', shift_id: o.ids[0] })).toMatchObject({ ok: false, error: expect.stringMatching(/on leave/) })
    const a = await createRequest('b1', 'ana', { kind: 'claim', shift_id: o.ids[0] }), b = await createRequest('b1', 'ben', { kind: 'claim', shift_id: o.ids[0] })
    if (!a.ok || !b.ok) throw new Error('claims refused')
    expect((await decideRequest('b1', a.id, true)).ok).toBe(true)
    expect(roster().find(s => s.id === o.ids[0])).toMatchObject({ staff_member_id: 'ana', start_time: '2026-12-30T18:00:00' })
    expect(await decideRequest('b1', b.id, true)).toMatchObject({ ok: false })
    // TEAM-2 changed this: a claim on a shift that has gone used to wait for ever. It is closed as 'filled' and the person is told.
    expect(req(b.id).status).toBe('declined'); expect(req(b.id).detail.closed).toBe('filled')
    expect(roster()).toHaveLength(3)
  })
  it('an approval that cannot be saved goes back to waiting and the open shift stays open', async () => {
    const o = await openShiftRows('b1', [{ date: '2026-12-30', start: '18:00', end: '22:00', break_minutes: 0, role: null, notes: null }]); if (!o.ok) throw new Error(o.error)
    const a = await createRequest('b1', 'ana', { kind: 'claim', shift_id: o.ids[0] }); if (!a.ok) throw new Error(a.error)
    h.fail = (t, op) => (t === 'pos_rosters' && op === 'update' ? 'boom' : null)
    expect(await decideRequest('b1', a.id, true)).toMatchObject({ ok: false, error: 'boom' })
    expect([req(a.id).status, h.t.staff_shifts[0].status]).toEqual(['pending', 'open'])
  })
})

describe('the clock', () => {
  const me = { business_id: 'b1', staff_member_id: 'ana' }
  const at = (iso: string) => new Date(iso)
  it('in, break, back, out: the break is what was taken and the hours paid leave it out', async () => {
    expect((await runClock(me, { action: 'in' }, at('2026-12-22T22:00:00Z'))).ok).toBe(true)
    expect(await runClock(me, { action: 'in' }, at('2026-12-22T22:01:00Z'))).toMatchObject({ ok: false })
    await runClock(me, { action: 'break_start' }, at('2026-12-23T02:00:00Z'))
    expect(clockState(h.t.pos_timesheets[0] as never, '2026-12-23T02:10:00Z')).toBe('on_break')
    await runClock(me, { action: 'break_end' }, at('2026-12-23T02:35:00Z'))
    await runClock(me, { action: 'out' }, at('2026-12-23T06:00:00Z'))
    expect(h.t.pos_timesheets[0]).toMatchObject({ break_minutes: 35, hours_worked: 7.42, status: 'pending', pay_rate_cents: 3500, clock_out: '2026-12-23T06:00:00.000Z' })
    expect(h.t.pos_timesheets[0].approved).toBeUndefined() // the owner approves, never the clock
  })
  it('BREAK-KEEP-1: a break a manager typed on a running shift is kept, and a tapped one is added to it', async () => {
    await runClock(me, { action: 'in' }, at('2026-12-22T22:00:00Z'))
    h.t.pos_timesheets[0].break_minutes = 30
    await runClock(me, { action: 'break_start' }, at('2026-12-23T02:00:00Z')); await runClock(me, { action: 'break_end' }, at('2026-12-23T02:10:00Z'))
    expect(h.t.pos_timesheets[0].break_minutes).toBe(40)
    await runClock(me, { action: 'break_start' }, at('2026-12-23T03:00:00Z')); await runClock(me, { action: 'break_end' }, at('2026-12-23T03:05:00Z'))
    await runClock(me, { action: 'out' }, at('2026-12-23T06:00:00Z'))
    expect(h.t.pos_timesheets[0]).toMatchObject({ break_minutes: 45, hours_worked: 7.25 })
  })
  it('BREAK-KEEP-1: and with no tapped break at all it still counts at clock-out', async () => {
    await runClock(me, { action: 'in' }, at('2026-12-22T22:00:00Z'))
    h.t.pos_timesheets[0].break_minutes = 30
    await runClock(me, { action: 'out' }, at('2026-12-23T06:00:00Z'))
    expect(h.t.pos_timesheets[0]).toMatchObject({ break_minutes: 30, hours_worked: 7.5 })
  })
  it('a forgotten clock-out is asked for, not counted as 26 hours', async () => {
    await runClock(me, { action: 'in' }, at('2026-12-21T22:00:00Z'))
    const now = at('2026-12-23T00:00:00Z')
    expect(clockState(h.t.pos_timesheets[0] as never, now.toISOString())).toBe('missed_out')
    expect(await runClock(me, { action: 'in' }, now)).toMatchObject({ ok: false })
    expect(await runClock(me, { action: 'missed_out', finished_at: '2026-12-23T10:30' }, now)).toMatchObject({ ok: false, status: 400 })
    expect((await runClock(me, { action: 'missed_out', finished_at: '2026-12-22T17:00', break_minutes: 30 }, now)).ok).toBe(true)
    expect(h.t.pos_timesheets[0]).toMatchObject({ clock_out: '2026-12-22T06:00:00.000Z', hours_worked: 7.5 })
  })
})

describe('timesheets: exceptions first', () => {
  const pay = { awards: ['restaurant' as const], state: 'VIC' as const, timezone: 'Australia/Melbourne' }
  const sheet = (more: Partial<SheetIn> = {}): SheetIn => ({ id: 't', staff_member_id: 'ana', staff_name: 'Ana', clock_in: '2026-12-21T22:00:00Z', clock_out: '2026-12-22T06:00:00Z', break_minutes: 30, hours_worked: 7.5, pay_rate_cents: 3500, approved: false, ...more })
  const plan = { start_time: '2026-12-22T09:00:00', end_time: '2026-12-22T17:00:00', break_minutes: 30, role: null }
  const kinds = (s: SheetIn, p: typeof plan | null = plan, had = true) => checkSheet(s, p, had, 'casual', pay, NOW.toISOString()).issues.map(i => i.kind)
  it('a normal day is clean', () => expect(checkSheet(sheet(), plan, true, 'casual', pay, NOW.toISOString())).toMatchObject({ clean: true, issues: [], from: '09:00', to: '17:00' }))
  it('late, no break, no clock-out, unrostered, each on its own', () => {
    expect(kinds(sheet({ clock_in: '2026-12-21T22:20:00Z' }))).toEqual(['late'])
    expect(kinds(sheet({ break_minutes: 0 }))).toEqual(['missed_break'])
    expect(kinds(sheet({ clock_out: null }))).toEqual(['no_clock_out'])
    expect(kinds(sheet(), null)).toEqual(['not_rostered'])
    expect(kinds(sheet({ clock_out: '2026-12-22T07:00:00Z' }))).toEqual(['longer'])
  })
  it('says nothing about being late when no roster was published', () => expect(kinds(sheet(), null, false)).toEqual([]))
  it('Sunday is paid at the award, not hours times the base rate', () => {
    const sun = sheet({ clock_in: '2026-12-19T22:00:00Z', clock_out: '2026-12-20T06:00:00Z' })
    expect(payFor(sun, 'casual', pay).cents).toBe(Math.round(7.5 * 3500 * 1.4)) // casual Sunday 175 / 125
  })
  it('no rate on file is unknown, never $0 and never clean', () => {
    const c = checkSheet(sheet({ pay_rate_cents: 0 }), plan, true, 'casual', pay, NOW.toISOString())
    expect([c.pay_cents, c.clean]).toEqual([null, false])
  })
  it('one unknown rate means no labour percentage', () => {
    const d = { date: '2026-12-22', hours: 7.5 }
    expect(labourWeek('a', 'b', [{ ...d, pay_cents: 30000 }], 1000).pct).toBe(30)
    expect(labourWeek('a', 'b', [{ ...d, pay_cents: 30000 }, { ...d, pay_cents: null }], 1000)).toMatchObject({ pct: null, unknown_pay: 1 })
  })
})

describe('leave', () => {
  it('declined is stored as rejected and shown as declined', () => {
    expect([leaveToStored('declined'), leaveToStored('approved'), leaveToShown({ status: 'rejected' }).status]).toEqual(['rejected', 'approved', 'declined'])
  })
  it('approved leave since the figure was set comes off it; before does not; nobody has a balance until one is set', () => {
    const b = { staff_member_id: 'ana', leave_type: 'annual', year: 2026, opening_balance_days: 12, accrued_days: 0, adjusted_days: 0, taken_days: 0, created_at: '2026-12-01T00:00:00Z' }
    const l = (start_date: string, days_taken: number) => ({ staff_id: 'ana', leave_type: 'annual', start_date, days_taken })
    expect(balancesFrom([b], [l('2026-12-10', 2), l('2026-11-10', 5), l('2026-12-11', -0.05)])[0].remaining_days).toBe(10)
    expect(balancesFrom([], [l('2026-12-10', 2)])).toEqual([])
  })
  it("the owner's availability form saves when the person can't work", async () => {
    const { POST } = await import('@/app/api/staff/availability/route')
    h.t.staff_availability = [{ id: 'old', business_id: 'b1', staff_member_id: 'ana', day_of_week: 6, is_recurring: true }]
    const res = await (POST as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'POST', body: JSON.stringify({ staff_member_id: 'ana', day_of_week: 6, available: true, start_time: '09:00', end_time: '15:00' }) }))
    expect(res.status).toBe(200)
    expect(h.t.staff_availability.map(r => [r.unavailable_from, r.unavailable_until])).toEqual([['00:00', '09:00'], ['15:00', '23:59']])
  })
  it("TEAM-7 — can't work on one date: one dated row, their usual week untouched, the same one twice is one, and a bad or past date is refused", async () => {
    const { POST } = await import('@/app/api/staff/availability/route')
    h.t.staff_availability = [{ id: 'old', business_id: 'b1', staff_member_id: 'ana', day_of_week: 2, unavailable_from: null, unavailable_until: null, is_recurring: true }]
    const put = async (b: object) => (POST as (r: Request) => Promise<Response>)(new Request('http://x', { method: 'POST', body: JSON.stringify({ staff_member_id: 'ana', available: false, ...b }) })), on = '2099-03-03'
    expect((await put({ specific_date: on })).status).toBe(200); expect((await put({ specific_date: on })).status).toBe(200)
    expect(h.t.staff_availability).toHaveLength(2); expect(h.t.staff_availability[0].id).toBe('old'); expect(h.t.staff_availability[1]).toMatchObject({ specific_date: on, is_recurring: false, unavailable_from: null }); expect(h.t.staff_availability[1].day_of_week ?? null).toBeNull()
    for (const bad of ['2020-01-01', '2099-13-40', 'tuesday']) expect((await put({ specific_date: bad })).status, bad).toBe(400)
    expect((await put({ specific_date: on, start_time: '15:00', end_time: '09:00' })).status).toBe(400); expect(h.t.staff_availability).toHaveLength(2)
  })
  it('TEAM-7 — every reader takes a dated row as that one date, never as every week', async () => {
    const { unavailableOn, clashesWithAvailability } = await import('./roster-shape'), { isUnavailable } = await import('./roster-cover'), { cantWork } = await import('./dayline'), { whyNotFree } = await import('./who-is-free'), { cellState } = await import('./schedule-grid')
    // 3 March 2099 is a Tuesday. day_of_week is set on purpose: the date must win over it.
    const row = { staff_member_id: 'ana', day_of_week: 2, specific_date: '2099-03-03', unavailable_from: null, unavailable_until: null }, that = '2099-03-03', next = '2099-03-10'
    for (const [day, off] of [[that, true], [next, false]] as const) {
      expect(unavailableOn(row, day)).toBe(off); expect(clashesWithAvailability(row, `${day}T09:00:00`, `${day}T12:00:00`)).toBe(off); expect(isUnavailable([row] as never, 'ana', day, '09:00', '12:00')).toBe(off)
      expect(cantWork([row], 'ana', day).length > 0).toBe(off); expect(!!cellState('ana', day, [], [row]).cant).toBe(off); expect(!!whyNotFree('ana', `${day}T09:00:00`, `${day}T12:00:00`, { shifts: [], leave: [], unavailable: [row] })).toBe(off)
    }
  })
})

describe('what the staff member is told', () => {
  it('moved and removed shifts, but not the one they agreed to give away', () => {
    const own = [{ shift_id: 's1', start_time: '2026-12-29T11:00:00', end_time: '2026-12-29T17:00:00', moved_from: { start: '2026-12-29T09:00:00', end: '2026-12-29T17:00:00', at: 'b' } }] as never
    const gone = (id: string) => ({ removed_at: 'a', removed_shift: { id, staff: 'ana', from: '2026-12-30T09:00:00', to: '2026-12-30T12:00:00' } })
    expect(whatChanged('ana', own, [gone('x')], [], () => 'Ben', '2026-12-23').map(c => c.key[0])).toEqual(['m', 'g'])
    const done = { id: 'q', requester_id: 'ana', target_id: 'ben', shift_date: '2026-12-30', status: 'approved', created_at: '', detail: { v: 1, kind: 'offer', peer: 'yes', message: null, closed: 'approved', closed_at: 'c', shift: { shift_id: 'x', week_start: '', start: '2026-12-30T09:00:00', end: '2026-12-30T12:00:00', role: null } } } as never
    expect(whatChanged('ana', [], [gone('x')], [done], () => 'Ben', '2026-12-23').map(c => c.key[0])).toEqual(['r'])
  })
  it('a renewed certificate hides the old one; expiry counts venue days', () => {
    const d = (id: string, expiry: string) => ({ id, staff_id: 'ana', type: 'rsa', name: 'RSA', expiry, has_file: false, checked: true, source: 'brought' as const })
    expect(currentDocs([d('a', '2026-01-01'), d('b', '2029-01-01')]).map(x => x.id)).toEqual(['b'])
    expect([expiryState('2026-12-22', '2026-12-23').state, expiryState('2027-01-10', '2026-12-23').state, expiryState('2027-06-10', '2026-12-23').state]).toEqual(['expired', 'soon', 'ok'])
  })
})
