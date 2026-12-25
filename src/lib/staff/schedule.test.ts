import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import path from 'node:path'
import { createRequire } from 'node:module'
/** TEAM-5 — the one schedule: rows, columns, groups, four weeks, and that nothing the three old views could do was lost. MUTATIONS: docs/aria/RUN-TEAM-5C.md. */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { reset, rowsOf, state } from './team3-fake-db'
import { EVERYONE, emptyAreaDays, offTheList, readView, scheduleRows, VIEW, type RowShift, type RowsIn } from './schedule-rows'
import type { LinePerson } from './dayline-load'
import { GET } from '@/app/api/staff/roster/dayline/route'

type J = Record<string, any>
const W = '2027-02-01', d = (n: number) => `2027-02-0${n}`
const who = (id: string, x: Partial<LinePerson> = {}): LinePerson => ({ id, name: id[0].toUpperCase() + id.slice(1) + ' Lee', first: id, job: 'Barista', color: null, agreed: null, type: 'casual', wants: null, they_said: null, elsewhere_hours: 0, ...x })
const s = (id: string, staff: string, day: string, a: string, z: string, x: J = {}) => ({ id, staff_member_id: staff, staff_name: staff, start_time: `${day}T${a}:00`, end_time: `${day}T${z}:00`, break_minutes: 0, area_id: null, area_name: null, cost_cents: 10000, ...x }) as unknown as RowShift & { staff_name: string }
const BAR = { id: 'bar', name: 'Bar' }, FLOOR = { id: 'fl', name: 'Floor' }
const rows = (x: Partial<RowsIn> = {}) => scheduleRows({ people: [who('ana'), who('ben', { job: 'Chef', agreed: 20 }), who('cas')], week: W, shifts: [s('1', 'ana', d(1), '09:00', '15:00', { area_id: 'bar', area_name: 'Bar' }), s('2', 'ben', d(1), '07:00', '12:00'), s('3', 'ana', d(2), '09:00', '14:00', { area_id: 'fl', area_name: 'Floor' })], shown: [d(1), d(2)], view: VIEW, pick: EVERYONE, areas: [BAR, FLOOR], pay: true, ...x })

describe('rows', () => {
  it('everyone is there, first to start first, with hours and agreed hours beside them', () => {
    const r = rows().rows; expect(r.map(x => x.p.id)).toEqual(['ben', 'ana', 'cas']); expect(r[1].cells).toMatchObject({ hours: '11 h', shifts: '2', area: 'Bar, Floor', cost: '$200', type: 'Casual' }); expect(r[0].cells.agreed).toBe('20 h agreed'); expect(r[2].cells).toMatchObject({ hours: '0 h', agreed: 'not recorded' })
    expect(rows({ view: { ...VIEW, sort: 'under' } }).rows[0].p.id).toBe('ben'); expect(rows({ view: { ...VIEW, sort: 'hours', down: true } }).rows[0].p.id).toBe('ana')
  })
  it('by area: a person in two areas is under both, those with none are still there', () => { const r = rows({ view: { ...VIEW, group: 'area' } }).rows; expect(r.map(x => [x.heading, x.p.id])).toEqual([['Bar', 'ana'], ['Floor', 'ana'], ['No area picked', 'ben'], [null, 'cas']]) })
  it('an area says which days have nobody', () => { expect(emptyAreaDays([BAR, FLOOR], [d(1), d(2)], [s('1', 'ana', d(1), '09:00', '15:00', { area_id: 'bar', area_name: 'Bar' })])).toEqual([{ name: 'Bar', days: [d(2)] }, { name: 'Floor', days: [d(1), d(2)] }]) })
  it('only one job, area or person, and how many that hides', () => { expect(rows({ pick: { ...EVERYONE, job: 'Chef' } })).toMatchObject({ hidden: 2 }); expect(rows({ pick: { ...EVERYONE, area: 'fl' } }).rows.map(x => x.p.id)).toEqual(['ana']) })
  it('a missing pay rate makes the wages unknown, never less; without the right to see pay there is no figure', () => { const shifts = [s('1', 'ana', d(1), '09:00', '15:00'), s('2', 'ana', d(2), '09:00', '15:00', { cost_cents: 0 })]; expect(rows({ shifts }).rows.find(x => x.p.id === 'ana')!.cells.cost).toBe('unknown'); expect(rows({ pay: false }).rows.map(x => x.cells.cost).join('')).toBe('') })
  it('a shift for someone who has left keeps a row', () => { expect(offTheList([who('ana')], [s('1', 'ana', d(1), '09:00', '15:00'), s('9', 'gone', d(1), '09:00', '15:00')])).toMatchObject([{ id: 'gone', gone: true, job: 'Not on your team list now' }]) })
  it('a kept view that is rubbish falls back to the usual one', () => { expect(readView({ group: 'x', cols: ['nope', 'job'], sort: 'zzz' })).toEqual({ ...VIEW, cols: ['job'] }) })
})

describe('four weeks', () => {
  const uid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
  const call = async (q: string) => { const r = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x' + q)); return { status: r.status, j: await r.json() as J } }
  const week = (id: number, w: string, published: boolean, shifts: J[]) => ({ id: uid(id), business_id: 'b1', outlet_id: 'o1', week_start: w, status: published ? 'published' : 'draft', published, shifts, updated_at: 'x' })
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-01T00:00:00Z') })
    const sh = (i: string, day: string) => ({ id: i, staff_member_id: uid(1), staff_name: 'Ana Lee', start_time: day + 'T09:00:00', end_time: day + 'T14:00:00', break_minutes: 0, cost_cents: 5555 })
    reset({ businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'T', industry: 'cafe', business_state: 'VIC', created_at: '2026-01-01T00:00:00Z' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Main', is_default: true, is_active: true }], business_hours: [],
      staff_members: [{ id: uid(1), business_id: 'b1', first_name: 'Ana', last_name: 'Lee', status: 'active', employment_type: 'casual', mobile: '0400 000 001', custom_fields: {} }, { id: uid(2), business_id: 'b1', first_name: 'Ben', last_name: 'Lee', status: 'active', employment_type: 'casual', mobile: null, custom_fields: {} }],
      pos_rosters: [week(5, W, true, [sh('a', d(1))]), week(6, '2027-02-08', false, [sh('b', '2027-02-09')])], staff_leave: [{ id: uid(7), business_id: 'b1', staff_id: uid(2), start_date: d(3), end_date: d(4), leave_type: 'compassionate', status: 'approved' }], staff_availability: [], staff_shifts: [], pos_sales: [], pos_timesheets: [], agent_settings: [], pos_staffing_rules: [], staff_documents: [], audit_logs: [] })
  })
  it('says which weeks staff can see, with no wages and no kind of leave', async () => {
    const r = await call(`?week_start=${W}&to=2027-02-28`); expect(r.status).toBe(200); expect(r.j.weeks).toEqual({ [W]: 'published', '2027-02-08': 'draft', '2027-02-15': 'empty', '2027-02-22': 'empty' }); expect(r.j.shifts).toHaveLength(2)
    expect(JSON.stringify(r.j)).not.toMatch(/5555|cost|compassionate|0400/); expect(r.j.away[0].word).toBe('On leave')
  })
  it('six weeks at most, and never backwards', async () => { expect((await call(`?week_start=${W}&to=2027-05-01`)).status).toBe(400); expect((await call(`?week_start=${W}&to=2027-01-01`)).status).toBe(400) })
  it('phone numbers are the owner’s alone', async () => {
    expect((await call('?phones=1')).j.phones).toEqual({ [uid(1)]: '0400000001' }); rowsOf('staff_members')[1].user_id = 'u-ben'; rowsOf('staff_members')[1].portal_enabled = true; rowsOf('staff_members')[1].custom_fields = { hr: { permissions: ['edit_roster'] } }; state.user = { id: 'u-ben' }
    expect((await call(`?week_start=${W}`)).status, 'this manager may open the roster').toBe(200); expect((await call('?phones=1')).status).toBe(403)
  })
})

it('four weeks drawn: a tap on this week edits, on another opens it; leave, open shifts and weekly hours show', async () => {
  const out = await build({ entryPoints: [path.resolve('src/components/staff/WeeksView.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime'], alias: { '@': path.resolve('src') }, logLevel: 'silent' })
  const m = { exports: {} as Record<string, never> }; new Function('require', 'module', 'exports', out.outputFiles[0].text)(createRequire(path.resolve('package.json')), m, m.exports)
  const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server'), days = Array.from({ length: 28 }, (_, i) => new Date(Date.parse(W + 'T12:00:00Z') + i * 86400000).toISOString().slice(0, 10))
  const shifts = [s('1', 'ana', d(1), '09:00', '15:00'), s('2', 'ana', '2027-02-09', '09:00', '14:30')]
  const html = renderToStaticMarkup(createElement(m.exports.default, { days, today: d(1), rows: scheduleRows({ people: [who('ana'), who('ben')], week: W, shifts, shown: days, view: VIEW, pick: EVERYONE, areas: [] }).rows, shifts, away: [{ staff_id: 'ben', from: d(3), to: d(4), word: 'On leave', asked: false }], open: [{ id: 'o', start: d(5) + 'T09:00:00', end: d(5) + 'T12:00:00' }], unavailable: [], weeks: { [W]: 'published', '2027-02-08': 'draft' }, inWeek: (x: string) => x <= '2027-02-07', pay: false, onShift: () => {}, onEmpty: () => {}, onDay: () => {} }))
  expect(html).toContain('9–3'); expect(html).toContain('9–2:30'); expect(html).toContain('>Out<'); expect(html).toContain('>Draft<'); expect(html.match(/>Leave</g)).toHaveLength(2); expect(html).toContain('1 open'); expect(html).toContain('>5.5<')
  expect(html).toContain('Add a shift for Ana Lee, Tue 2 Feb'); expect(html).toContain('Open the week for Ana Lee, Wed 10 Feb'); expect(html).not.toMatch(/undefined|NaN|\[object/)
})

describe('nothing the three views could do was lost', () => {
  const src = (f: string) => readFileSync(f, 'utf8'), sch = src('src/components/staff/Schedule.tsx'), line = src('src/components/staff/DayLine.tsx'), weeks = src('src/components/staff/WeeksView.tsx'), page = src('src/app/dashboard/staff/roster/page.tsx'), sheets = src('src/components/staff/DayLineSheets.tsx'), host = src('src/components/staff/ScheduleSheets.tsx'), panel = src('src/components/staff/ShiftPanel.tsx')
  it.each<[string, () => boolean]>([
    ['add a shift by tapping an empty day, or drawing it', () => line.includes('onPlace(p.id, d, minuteAt(') && line.includes('onDraw(p.id, d, s.a, s.b, area)') && weeks.includes('onEmpty(x.p.id, d, {')],
    ['open a shift, change everything on it', () => ['<ShiftLine', 'label="Start time"', 'Area<select', 'Job<select', 'Comment, for them to read', 'Jobs to do, one on each line'].every(x => panel.includes(x)) && line.includes("onSheet({ k: 'shift', id: s.id })") && sch.includes("openSheet({ k: 'shift', id: mine.id })")],
    ['take a shift off', () => panel.includes('Take it off') && panel.includes('onChange(others,')],
    ['give it to someone, move it, drag it', () => panel.includes('Give it to someone else') && line.includes('onDown: grab(s, false)')],
    ['see leave, times they can’t work, and what they answered', () => ['away.word', 'cantWork(', 'declined_at'].every(x => (line + src('src/components/staff/dayline-bits.tsx')).includes(x))],
    ['see what a shift costs', () => panel.includes('usd(cost.now)') && weeks.includes('usd(s.cost_cents)')],
    ['read the week by area, and where nobody is', () => sch.includes('emptyAreaDays(') && sch.includes('Put people together by')],
    ['group by job, order by start, name or hours owed', () => ['value="job"', 'value="start"', 'value="name"', 'value="under"'].every(x => sch.includes(x))],
    ['every tool of the old sheet', () => ['Swap', 'Copy to other weeks', 'Lock it', 'Unlock it', 'Mark absent', 'Undo absent', 'Find cover', 'Move to open shifts', 'Every week', 'The day before', 'The day after', 'Split here', 'Break here'].every(x => panel.includes(x))],
    ['wide hours through the whole week', () => sch.includes('Wide hours in the week')],
    ['short stretches and who is free', () => line.includes('<ShortSheet')],
    ['fill an open shift, and now make one', () => line.includes('<CoverSheet') && sch.includes('<OpenShiftSheet')],
    ['hours someone wants, and calling them', () => host.includes('<PersonSheet') && line.includes("onSheet({ k: 'person'") && sch.includes('onPerson={')],
    ['the plain grid when the rest cannot be read', () => page.includes('<RosterGrid') && page.includes('{lineFailed && !loading && !loadFailed')],
  ])('%s', (_n, ok) => { expect(ok()).toBe(true) })
  // TEAM-7 — rewritten, not dropped. This asserted the old week toolbar's props (onPrevWeek / onNextWeek). The toolbar's place was taken by the one
  // tool row (RosterBar), which is handed the same asking function for every way of changing week: the arrows, the presets and custom dates.
  it('changing week asks before it loses unsaved changes', () => { const barSrc = src('src/components/staff/RosterBar.tsx'); expect(page).toContain('onWeek: openWeek'); expect(barSrc).toContain('p.onWeek(shiftWeek(p.weekStart, -1))'); expect(barSrc).toContain('p.onWeek(shiftWeek(p.weekStart, 1))'); expect(barSrc).not.toMatch(/setWeekStart/); expect(page).toContain("if (dirty.current && !confirm(") })
})
it('agreed hours on a person’s file count as contracted in a draft, unless another number was typed', () => { const f = readFileSync('src/lib/staff/scheduler-load.ts', 'utf8'); expect(f).toContain('contract: { ...onFile, ...auto.contract }'); expect(f).toContain("m.employment_type === 'casual' ? null") })
