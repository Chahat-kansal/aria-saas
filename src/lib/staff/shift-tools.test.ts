import { beforeEach, describe, expect, it, vi } from 'vitest'
import { build } from 'esbuild'
import path from 'node:path'
import { createRequire } from 'node:module'
/** TEAM-5 — shift tools, repeating weeks and time off from the roster. MUTATIONS: docs/aria/RUN-TEAM-5D.md. No text or email leaves this file. */
const sms = vi.fn(async (_to: string, _m: string) => ({ ok: true }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: (a: string, b: string) => sms(a, b) }))
import { reset, rowsOf, state } from './team3-fake-db'
import { GET as GETdraft, POST as POSTweek } from '@/app/api/staff/roster/route'
import { POST as POSTpattern } from '@/app/api/staff/roster/pattern/route'
import { POST as POSTpublish } from '@/app/api/staff/roster/publish/route'
import { POST as POSTshift } from '@/app/api/staff/roster/shift/route'
import { POST as POSToff } from '@/app/api/staff/roster/time-off/route'
import { POST as POSTcover } from '@/app/api/staff/cover/route'
import type { ShiftEntry } from './roster'
import { withPending } from './roster-pending'
import { rosterChanges } from './roster-history'
import { fillWeek, onlyFixed, patternKey, shiftsIn, type Pattern } from './roster-pattern'
import { keepPatternsFilled } from './roster-pattern-store'
import { copyShift, exchange, exchangeProblems, heldFast, repeatPlan } from './shift-edits'
import { withParts } from './shift-parts'
import { applyTimeOff, daysOff, gapsOf, partNote, partOf } from './time-off'
import { loadAttention } from './attention'

type J = Record<string, any>
const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, ANA = uid(1), BEN = uid(2), CAS = uid(3), W = '2027-02-01', d = (n: number) => `2027-02-${String(n).padStart(2, '0')}`
const sh = (id: string, staff: string, day: string, a = '09:00', z = '15:00', x: J = {}): ShiftEntry => ({ id, staff_member_id: staff, staff_name: staff === ANA ? 'Ana Lee' : staff === BEN ? 'Ben Lee' : 'Cas Lee', staff_color: '#111', outlet_id: 'o1', area_id: null, area_name: null, role: 'Barista', start_time: `${day}T${a}:00`, end_time: `${day}T${z}:00`, break_minutes: 0, hours: 6, cost_cents: 100, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled', ...x })
const none = { near: [], unavailable: [], leave: [], rest_hours: 10, max_week_hours: null, shortest_hours: null } as never

describe('one shift', () => {
  const s = sh('1', ANA, d(1), '09:00', '15:00', { confirmed_by_staff: true, told: 'x', locked: true, absent: { reason: 'Sick', at: '', by: '' }, declined_at: 'x', tasks: [{ id: 't', title: 'Bins', done_at: 'x' }] })
  it('a copy starts clean: not confirmed, not told, not locked, not absent, jobs not done', () => { const c = copyShift(s, d(3), { id: BEN, name: 'Ben Lee' }, 'n'); expect(c).toMatchObject({ id: 'n', staff_member_id: BEN, start_time: d(3) + 'T09:00:00', end_time: d(3) + 'T15:00:00', confirmed_by_staff: false, told: null, locked: false, absent: null, declined_at: null, cost_cents: 0 }); expect(c.tasks![0].done_at).toBeNull(); expect(copyShift(s, d(3), null, 'n')).toMatchObject({ staff_member_id: ANA, confirmed_by_staff: false, told: null, locked: false, absent: null }) })
  it('a shift past midnight copies past midnight', () => { expect(copyShift(sh('1', ANA, d(1), '20:00', '23:00', { end_time: d(2) + 'T02:00:00' }), d(3), null, 'n').end_time).toBe(d(4) + 'T02:00:00') })
  it('a swap changes the people and not the times, and says when it would not work', () => {
    const week = [sh('1', ANA, d(1)), sh('2', BEN, d(2), '10:00', '14:00'), sh('3', BEN, d(1), '14:00', '18:00')], next = exchange(week, '1', '2')
    expect(next.map(x => [x.id, x.staff_member_id])).toEqual([['1', BEN], ['2', ANA], ['3', BEN]]); expect(next[0].start_time).toBe(d(1) + 'T09:00:00')
    expect(exchangeProblems(week, '1', '2', none, id => (id === BEN ? 'Ben' : 'Ana'))).toHaveLength(1); expect(exchangeProblems(week.slice(0, 2), '1', '2', none, () => 'x')).toEqual([])
  })
  it('repeating skips a day they are already on, and says so', () => { const r = repeatPlan(sh('1', ANA, d(1)), 3, [sh('1', ANA, d(1)), sh('2', ANA, d(2))], none); expect(r.map(x => !!x.why)).toEqual([true, false, false]) })
  it('locked and absent shifts are held', () => { expect(heldFast({ locked: true })).toContain('locked'); expect(heldFast({ absent: { reason: 'x', at: '', by: '' } })).toContain('absent'); expect(heldFast({})).toBeNull() })
})

describe('time off on a shift', () => {
  const off = (x: J) => ({ staff_id: ANA, from: d(1), to: d(1), part: null, leave_id: 'L', at: 'now', by: 'Owner', ...x })
  it('the middle of a shift cuts it in two, and the gap is only the middle', () => {
    const r = applyTimeOff([sh('1', ANA, d(1))], off({ part: { from: '11:00', to: '13:00' } }), true, () => 'n'); expect(r.shifts.map(x => [x.id, x.start_time.slice(11, 16), x.end_time.slice(11, 16)])).toEqual([['1', '09:00', '11:00'], ['n', '13:00', '15:00']])
    expect(gapsOf([sh('1', ANA, d(1))], off({ part: { from: '11:00', to: '13:00' } }))).toMatchObject([{ date: d(1), start: '11:00', end: '13:00', break_minutes: 0 }])
  })
  it('a whole day leaves the shift standing empty, and never says why', () => { const r = applyTimeOff([sh('1', ANA, d(1)), sh('2', BEN, d(1))], off({}), true, () => 'n'); expect(r.empty).toHaveLength(1); expect(r.shifts[0].absent).toMatchObject({ reason: 'On leave', leave_id: 'L' }); expect(r.shifts[1].absent).toBeUndefined(); expect(gapsOf([sh('1', ANA, d(1), '09:00', '15:00', { break_minutes: 30 })], off({}))).toMatchObject([{ start: '09:00', end: '15:00', break_minutes: 30 }]) })
  it('the hours are read back from the note, and an ordinary note is whole days', () => { const n = partNote({ from: '11:00', to: '13:00' }, 'Dentist'); expect(partOf({ start_date: d(1), end_date: d(1), notes: n })).toEqual({ from: '11:00', to: '13:00' }); expect(partOf({ start_date: d(1), end_date: d(1), notes: 'Part day maybe' })).toBeNull(); expect(partOf({ start_date: d(1), end_date: d(2), notes: n })).toBeNull() })
  it('part of a day with no usual day on file is unknown, not a guess', () => { expect(daysOff([], ANA, d(1), d(1), { from: '11:00', to: '13:00' }, null)).toBeNull(); expect(daysOff([], ANA, d(1), d(1), { from: '11:00', to: '13:00' }, 8)).toBe(.25) })
})

describe('repeating weeks', () => {
  const p: Pattern = { weeks: 2, start: d(1), end: null, outlet_id: null, filled_to: null, shifts: [{ week: 0, day: 0, start: '09:00', end: '15:00', break_minutes: 30, area_id: null, area_name: null, role: null }, { week: 1, day: 4, start: '18:00', end: '01:00', break_minutes: 0, area_id: null, area_name: null, role: null }] }
  const ana = { id: ANA, name: 'Ana Lee', color: null, position: 'Barista' }, free = { shifts: [], unavailable: [], leave: [] } as never; let n = 0
  it('week one, then week two, then round again', () => { expect(['2027-02-01', '2027-02-08', '2027-02-15'].map(m => shiftsIn(p, m, ana, () => 'n' + ++n).map(s => [s.start_time, s.end_time]))).toEqual([[[d(1) + 'T09:00:00', d(1) + 'T15:00:00']], [[d(12) + 'T18:00:00', d(13) + 'T01:00:00']], [[d(15) + 'T09:00:00', d(15) + 'T15:00:00']]]) })
  it('a shift changed by hand is theirs: it stays, and the pattern does not add another', () => { const [mine] = shiftsIn(p, W, ana, () => 'a'), edited = { ...mine, end_time: d(1) + 'T16:00:00' }, r = fillWeek([edited], shiftsIn(p, W, ana, () => 'b'), ANA, W, free); expect(r.shifts).toEqual([edited]); expect(r.skipped[0].why).toBe('already has a shift that day') })
  it('only a week of fixed shifts can be built around', () => { const [a] = shiftsIn(p, W, ana, () => 'a'); expect(onlyFixed([a])).toBe(true); expect(onlyFixed([a, sh('2', BEN, d(1))])).toBe(false); expect(onlyFixed([{ ...a, end_time: d(1) + 'T16:00:00' }])).toBe(false); expect(onlyFixed([])).toBe(false) })
})

describe('changes waiting on a published week', () => {
  it('a lock and parts are the owner’s own edits and are kept', () => { const b = [sh('1', ANA, d(1))]; expect(withPending(b, { base: b, shifts: [{ ...b[0], locked: true }] })[0].locked).toBe(true); const cut = withParts(b[0], [{ kind: 'work', min: 180, area_id: null, area_name: null }, { kind: 'work', min: 180, area_id: 'fl', area_name: 'Floor' }]); expect(withPending(b, { base: b, shifts: [cut] })[0].parts).toHaveLength(2) })
  it('someone marked absent since stays absent on the owner’s copy', () => { const b = [sh('1', ANA, d(1))], live = [{ ...b[0], absent: { reason: 'Sick', at: '', by: '' } }]; expect(withPending(live, { base: b, shifts: [{ ...b[0], notes: 'Keys' }] })[0]).toMatchObject({ notes: 'Keys', absent: { reason: 'Sick' } }) })
  it('the history says absent, never why', () => { const b = sh('1', ANA, d(1)); expect(JSON.stringify(rosterChanges([b], [{ ...b, absent: { reason: 'Sick', at: '', by: '' } }]))).toBe(JSON.stringify([{ staff: 'Ana Lee', day: d(1), what: 'marked absent' }])) })
})

describe('on the saved roster', () => {
  const NEXT = '2027-02-08', call = async (f: unknown, body: J, url = 'http://t/x') => { const r = await (f as (r: Request) => Promise<Response>)(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })); return { status: r.status, j: await r.json() as J } }
  const week = (n: number, w: string, published: boolean, shifts: ShiftEntry[]) => ({ id: uid(n), business_id: 'b1', outlet_id: 'o1', week_start: w, status: published ? 'published' : 'draft', published, shifts, updated_at: 'v1' })
  const at = (w: string) => rowsOf('pos_rosters').find(r => r.week_start === w) as J | undefined, live = (w: string) => ((at(w)?.shifts ?? []) as J[]).filter(s => s.start_time) as unknown as ShiftEntry[]
  const manager = (id: string, permissions: string[]) => { Object.assign(rowsOf('staff_members').find(m => m.id === id)!, { user_id: 'u-m', portal_enabled: true, custom_fields: { hr: { permissions } } }); state.user = { id: 'u-m' } }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T22:00:00Z') }); sms.mockClear()   // Monday 1 February, 9 am
    const m = (id: string, first: string, x: J = {}) => ({ id, business_id: 'b1', first_name: first, last_name: 'Lee', status: 'active', employment_type: 'casual', position: 'Barista', mobile: '0400000001', custom_fields: {}, updated_at: 'v1', ...x })
    reset({ businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'T', industry: 'cafe', business_state: 'VIC', created_at: '2026-01-01T00:00:00Z' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Main', is_default: true, is_active: true }], business_hours: [], staff_members: [m(ANA, 'Ana'), m(BEN, 'Ben'), m(CAS, 'Cas')],
      pos_rosters: [week(5, W, true, [sh('a', ANA, d(3)), sh('b', BEN, d(3)), sh('c', BEN, d(4))]), week(6, '2027-02-15', true, [sh('z', CAS, d(16))])], staff_leave: [], staff_availability: [], staff_shifts: [], pos_sales: [], pos_timesheets: [], agent_settings: [], pos_staffing_rules: [], staff_documents: [], audit_logs: [], staff_pay_rates: [], shift_requests: [] })
  })
  it('absent marks the saved shift, makes one open shift for the gap, and is one gap to the owner, not two', async () => {
    const r = await call(POSTshift, { action: 'absent', week_start: d(3), shift_id: 'a', staff_id: ANA, reason: 'Sick', open: true }); expect(r).toMatchObject({ status: 200, j: { open: 1, published: true } })
    expect(live(W).find(s => s.id === 'a')).toMatchObject({ absent: { reason: 'Sick' }, staff_member_id: ANA }); expect(rowsOf('staff_shifts')).toHaveLength(1); expect(sms).not.toHaveBeenCalled()
    const a = await loadAttention('b1'); expect(a.open).toHaveLength(1); expect(a.cant_work).toHaveLength(0)
    expect((await call(POSTshift, { action: 'back', week_start: d(3), shift_id: 'a', staff_id: ANA })).status).toBe(200); expect(live(W).find(s => s.id === 'a')!.absent).toBeNull()
  })
  it('a manager cannot mark themselves off, even by naming someone else; nor make the open shift', async () => {
    manager(ANA, ['edit_roster']); expect((await call(POSTshift, { action: 'absent', week_start: d(3), shift_id: 'a', staff_id: ANA, reason: 'x' })).status).toBe(403)
    expect((await call(POSTshift, { action: 'absent', week_start: d(3), shift_id: 'a', staff_id: BEN, reason: 'x' })).status).toBe(409); expect(live(W).some(s => s.absent)).toBe(false)
    expect((await call(POSTshift, { action: 'absent', week_start: d(3), shift_id: 'b', staff_id: BEN, reason: 'x', open: true })).status).toBe(403); expect(rowsOf('staff_shifts')).toHaveLength(0)
    expect((await call(POSTshift, { action: 'absent', week_start: d(3), shift_id: 'b', staff_id: BEN, reason: 'x' })).status).toBe(200)
  })
  it('time off is one approved leave row, and the shifts under it stand empty', async () => {
    const r = await call(POSToff, { staff_id: BEN, from: d(3), to: d(4), leave_type: 'compassionate', part: null, note: null, days: null, open: true }); expect(r).toMatchObject({ status: 201, j: { empty: 2, days: 2, open: 2, missed: [] } })
    expect(rowsOf('staff_leave')).toMatchObject([{ staff_id: BEN, status: 'approved', leave_type: 'compassionate', days_taken: 2 }]); expect(live(W).filter(s => s.absent).map(s => s.absent!.reason)).toEqual(['On leave', 'On leave']); expect(JSON.stringify(at(W)!.shifts)).not.toContain('compassionate'); expect(sms).not.toHaveBeenCalled()
    expect((await call(POSToff, { staff_id: BEN, from: d(4), to: d(4), leave_type: 'annual', part: null, note: null, days: null })).status).toBe(409); expect(rowsOf('staff_leave')).toHaveLength(1)
  })
  it('time off needs both rights, and never for yourself', async () => {
    const ask = { staff_id: BEN, from: d(3), to: d(3), leave_type: 'annual', part: null, note: null, days: null }
    manager(ANA, ['edit_roster']); expect((await call(POSToff, ask)).status).toBe(403); manager(ANA, ['approve_leave']); expect((await call(POSToff, ask)).status).toBe(403)
    manager(ANA, ['approve_leave', 'edit_roster']); expect((await call(POSToff, { ...ask, staff_id: ANA })).status).toBe(403); expect(rowsOf('staff_leave')).toHaveLength(0); expect((await call(POSToff, ask)).status).toBe(201)
  })
  it('copies go on later drafts, never a week staff can see', async () => { const r = await call(POSTshift, { action: 'later', outlet_id: null, shifts: [sh('n', ANA, d(10)), sh('m', ANA, d(17))] }); expect(r.j.added).toEqual([{ day: d(10) }]); expect(r.j.skipped).toEqual([{ day: d(17), why: 'that week is already published' }]); expect(at(NEXT)).toMatchObject({ published: false }); expect(live('2027-02-15')).toHaveLength(1) })
  const pattern = { weeks: 1, start: NEXT, end: null, outlet_id: null, shifts: [{ week: 0, day: 1, start: '09:00', end: '15:00', break_minutes: 30 }] }
  it('a pattern fills drafts only; a shift taken off stays off; taking it away takes its shifts', async () => {
    const r = await call(POSTpattern, { action: 'save', staff_id: ANA, pattern, weeks_ahead: 4 }); expect(r.j.weeks.map((w: J) => [w.week, w.added, !!w.left])).toEqual([[NEXT, 1, false], ['2027-02-15', 0, true], ['2027-02-22', 1, false], ['2027-03-01', 1, false]]); expect(live('2027-02-15')).toHaveLength(1); expect(live(NEXT)[0].pattern).toBe(patternKey(live(NEXT)[0]))
    at(NEXT)!.shifts = []; rowsOf('agent_settings').push({ business_id: 'b1', agent_type: 'roster_patterns', enabled: false, config: { on: true }, updated_at: 'v1' }); expect(await keepPatternsFilled()).toEqual({ people: 1, added: 0, failed: [] }); expect(live(NEXT)).toHaveLength(0)
    await call(POSTpattern, { action: 'clear', staff_id: ANA }); expect(live('2027-02-22')).toHaveLength(0)
  })
  it('TEAM-7 — filling again adds only weeks not filled before, so a shift taken off stays off; with no pattern it says so; a manager needs the same permission as to save', async () => {
    expect((await call(POSTpattern, { action: 'fill', staff_id: ANA, weeks_ahead: 4 })).status).toBe(409)
    await call(POSTpattern, { action: 'save', staff_id: ANA, pattern, weeks_ahead: 1 }); expect(live(NEXT)).toHaveLength(1); at(NEXT)!.shifts = []
    const r = await call(POSTpattern, { action: 'fill', staff_id: ANA, weeks_ahead: 4 }); expect(r.status).toBe(200); expect(live(NEXT), 'the one taken off').toHaveLength(0); expect(live('2027-02-22')).toHaveLength(1); expect(r.j.weeks.some((w: J) => w.week === NEXT)).toBe(false)
    manager(BEN, ['approve_leave']); expect((await call(POSTpattern, { action: 'fill', staff_id: ANA, weeks_ahead: 4 })).status).toBe(403); manager(BEN, ['edit_roster']); expect((await call(POSTpattern, { action: 'fill', staff_id: BEN, weeks_ahead: 4 })).status, 'never their own').toBe(403)
  })
  it('nothing is filled by itself until the owner says so, and only the owner can', async () => {
    await call(POSTpattern, { action: 'save', staff_id: ANA, pattern, weeks_ahead: 1 }); expect(await keepPatternsFilled()).toMatchObject({ people: 0, added: 0 }); expect(at('2027-02-22')).toBeUndefined()
    expect((await call(POSTpattern, { action: 'auto', on: true })).status).toBe(200); expect(rowsOf('audit_logs').some(l => l.resource_type === 'roster_patterns')).toBe(true); expect(await keepPatternsFilled()).toEqual({ people: 1, added: 1, failed: [] }); expect(live('2027-02-22')).toHaveLength(1)
    manager(BEN, ['edit_roster']); expect((await call(POSTpattern, { action: 'auto', on: false })).status).toBe(403); expect((await call(POSTpattern, { action: 'save', staff_id: BEN, pattern, weeks_ahead: 1 })).status).toBe(403)
  })
  it('publishing tells nobody about a shift they are marked off', async () => {
    await call(POSTshift, { action: 'absent', week_start: d(3), shift_id: 'a', staff_id: ANA, reason: 'Sick' }); const r = await call(POSTpublish, { week_start: W, shifts: live(W), notify_all: true }); expect(r.status).toBe(200); expect(sms.mock.calls.map(c => c[1]).filter(t => t.includes('Ana'))).toEqual([]); expect(sms.mock.calls.length).toBe(1)
    expect(live(W).find(s => s.id === 'a')!.absent).toBeTruthy()
  })
  it('a shift moved to open shifts does not come back from changes that were waiting', async () => {
    await call(POSTweek, { week_start: W, status: 'draft', shifts: live(W).map(s => (s.id === 'a' ? { ...s, notes: 'Keys' } : s)) }); for (const s of at(W)!.shifts as J[]) s.outlet_id = null; expect((await call(POSTcover, { shift_id: 'a', action: 'open' })).status).toBe(200)
    const r = await (GETdraft as unknown as (r: Request) => Promise<Response>)(new Request(`http://t/x?week_start=${W}`)), j = await r.json() as J; expect(j.shifts.map((s: J) => s.id).sort()).toEqual(['b', 'c']); expect(rowsOf('staff_shifts')).toHaveLength(1)
  })
})

describe('the panel', async () => {
  const out = await build({ entryPoints: [path.resolve('src/components/staff/ShiftPanel.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', '@tanstack/react-query', 'next/*'], alias: { '@': path.resolve('src') }, logLevel: 'silent' })
  const m = { exports: {} as J }; new Function('require', 'module', 'exports', out.outputFiles[0].text)(createRequire(path.resolve('package.json')), m, m.exports)
  const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server'), no = () => undefined
  const draw = (x: J, o: J = {}) => { const s = sh('1', ANA, d(3), '09:00', '15:00', { cost_cents: 12345, ...x }); return renderToStaticMarkup(createElement(m.exports.default, { shift: s, wide: true, shifts: [s], breaches: [], week: [d(1), d(2), d(3), d(4), d(5), d(6), d(7)], site: null, areas: [{ id: 'bar', name: 'Bar' }], usual: [{ start: '07:00', end: '15:00', break_minutes: 30, times: 3 }], tools: { dirty: false, published: true, save: async () => true, reload: no }, shop: { from: 6, to: 18 }, undo: null, onLive: no, onChange: no, onSettle: no, onEveryWeek: no, onClose: no, data: { owner: true, pay: false, today: d(1), people: [{ id: ANA, name: 'Ana Lee', first: 'Ana', job: 'Barista', agreed: null, wants: null }], check: { ...(none as J), ...o.check }, needs: [], open: [], away: o.away ?? [] } })) }
  it('the shift is a line: both ends, the break and its two edges can each be held, and say what they are', () => { const t = draw({ break_minutes: 30, break_at: '12:00' }); for (const w of ['aria-label="The whole shift"', 'aria-label="Start"', 'aria-label="Finish"', 'aria-label="Break"', 'aria-label="Break starts"', 'aria-label="Break ends"', 'aria-valuetext="9 am"', 'aria-valuetext="12 to 12:30 pm"', '7 am to 3 pm', 'Give it to someone else', 'Take it off']) expect(t, w).toContain(w); expect((t.match(/role="slider"/g) ?? []).length).toBe(6) })
  it('someone without the right to see pay sees no dollar', () => { expect(draw({})).not.toContain('$'); expect(draw({})).not.toContain('12345') })
  it('what is wrong is said on the panel while you work, not after', () => { expect(draw({}, { check: { leave: [{ staff_id: ANA, start_date: d(3), end_date: d(3), status: 'approved' }] }, away: [{ staff_id: ANA, from: d(3), to: d(3), word: 'On leave', asked: false }] })).toContain('Ana is on leave that day.') })
  it('a locked shift can only be unlocked; an absent one covered or undone', () => { const l = draw({ locked: true }); expect(l).toContain('Unlock it'); for (const w of ['data-end', 'Take it off', 'Give it to someone', 'Same shift on', 'type="time"']) expect(l, w).not.toContain(w); const a = draw({ absent: { reason: 'Sick', by: 'Owner', at: '' } }); expect(a).toContain('Undo absent'); expect(a).toContain('Find cover'); expect(a).not.toContain('Take it off'); expect(a).not.toContain('data-end') })
})
