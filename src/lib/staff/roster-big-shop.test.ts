import { afterEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-7 round 3 (bar 11) — the week Aria builds for the 35-person shop, judged by the bar check's own measures
 * (scripts/team-bars/checks/bar-11.mjs), in memory: the same people, leave, availability, certificates and eight weeks of sales.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { reset } from './team3-fake-db'
import { draftRosterWeek, peopleNeeded } from './scheduler-load'
import { checkWeek, stopped } from './roster-check-load'
import { loadDayLine, loadLineNeeds } from './dayline-load'
import { openAfter } from './open-on-screen'
import { setBuildOpenings } from './build-openings'
import { hourCells } from './dayline'
import { loadTeamDays } from './rostered'
import { naiveWall } from './roster-shape'
import { AGREED_SLACK_HOURS } from './scheduler'
import { QUICK, meanwhile, quickBreaches } from './quick-check'
import { rowsOf } from './team3-fake-db'
import { bigShop, overrides } from '../../../scripts/phone-pass/big-shop.mjs'
type J = Record<string, any>
const add = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)
afterEach(() => { vi.useRealTimers() })
const TZ = 'Australia/Melbourne'
async function built(now: string) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
  const shop = bigShop(Date.parse(now)) as J, BIZ = shop.tables.staff_members[0].business_id, O = overrides as J
  const skills = new Map(shop.tables.staff_skills.map((s: J) => [s.id, s.name]))
  reset({ ...shop.tables, staff_members: shop.tables.staff_members.map((m: J) => ({ ...m, staff_member_skills: shop.tables.staff_member_skills.filter((k: J) => k.staff_member_id === m.id).map((k: J) => ({ staff_skills: { name: skills.get(k.skill_id) } })) })),
    businesses: [{ id: BIZ, ...O.businesses.row }], pos_outlets: [{ ...O.pos_outlets.row, business_id: BIZ }], business_hours: Array.from({ length: 7 }, (_, i) => ({ business_id: BIZ, ...O.business_hours.row(i) })),
    training_certificates: [], pos_staffing_rules: [], agent_settings: [], staff_pay_rates: [], labour_demand_forecast: [], sales_plans: [], audit_logs: [], shift_swaps: [] })
  const W = shop.next, d = await draftRosterWeek(BIZ, W, { outletId: O.pos_outlets.row.id, now: new Date(now) })
  return { shop, BIZ, W, d }
}

// 29 December: seven open days, the week the joined run measured. 26 December: two public holidays. 10 February: an ordinary week.
describe.each(['2026-12-29T01:00:00Z', '2026-12-26T01:00:00Z', '2027-02-10T01:00:00Z'])('the 35-person shop, built on %s', now => {
  it('agreed hours both ways, no rule broken, nobody on leave, every needed hour covered or open', async () => {
    const { shop, BIZ, W, d } = await built(now), site = d.outlet_id!, end = add(W, 6)
    expect(d.shifts.length).toBeGreaterThan(40)
    const leave = shop.tables.staff_leave.filter((l: J) => l.status === 'approved' && l.start_date <= end && l.end_date >= W)
    const hours = (id: string) => +d.shifts.filter(s => s.staff_member_id === id).reduce((n, s) => n + s.hours, 0).toFixed(2)
    const lapsed = shop.tables.staff_documents.filter((x: J) => x.expiry_date < W).map((x: J) => x.staff_id) as string[]
    const agreed = shop.tables.staff_members.filter((s: J) => s.custom_fields?.hr?.week_hours && !leave.some((l: J) => l.staff_id === s.id))
    const far = agreed.filter((s: J) => !lapsed.includes(s.id) && Math.abs(hours(s.id) - s.custom_fields.hr.week_hours) > 2).map((s: J) => `${s.first_name} ${hours(s.id)} of ${s.custom_fields.hr.week_hours}`)
    expect(far).toEqual([]); expect(AGREED_SLACK_HOURS).toBe(2)
    // Al's first aid has run out: off, by name, with the reason, and his hours are not called a second miss.
    expect(lapsed).toHaveLength(1); expect(hours(lapsed[0])).toBe(0)
    expect(d.warnings.filter(w => w.startsWith('Al Reyes'))).toEqual([expect.stringContaining('was left off: their First aid certificate ran out')])
    expect(d.shifts.filter(s => leave.some((l: J) => l.staff_id === s.staff_member_id && s.start_time.slice(0, 10) >= l.start_date && s.start_time.slice(0, 10) <= l.end_date))).toEqual([])
    // Everybody's shifts are in an area, and it is one they have worked in.
    const been = new Map<string, Set<string>>(); for (const r of shop.tables.pos_rosters) for (const s of r.shifts) been.set(s.staff_member_id, (been.get(s.staff_member_id) ?? new Set()).add(s.area_id))
    expect(d.shifts.filter(s => !s.area_id || !s.area_name || !been.get(s.staff_member_id)!.has(s.area_id)).map(s => s.staff_name)).toEqual([])
    // The night-fill team: nights only, at times each has worked in the last weeks. Nobody else is put on nights.
    const night = shop.tables.staff_members.filter((s: J) => /^Night Fill/.test(s.position)).map((s: J) => s.id), late = d.shifts.filter(s => s.end_time.slice(0, 10) > s.start_time.slice(0, 10)), theirs = d.shifts.filter(s => night.includes(s.staff_member_id))
    expect(night).toHaveLength(6); expect(theirs.length).toBeGreaterThan(15); expect(theirs.filter(s => !late.includes(s))).toEqual([]); expect(late.filter(s => !night.includes(s.staff_member_id))).toEqual([])
    const starts = new Set(shop.tables.pos_rosters.flatMap((r: J) => r.shifts.map((s: J) => s.staff_member_id + s.start_time.slice(11, 16)))); expect(theirs.filter(s => !starts.has(s.staff_member_id + s.start_time.slice(11, 16)))).toEqual([])
    // Leave asked for and not answered: either they are off, or it is said by name.
    const asks = shop.tables.staff_leave.filter((l: J) => l.status === 'pending' && l.start_date <= end && l.end_date >= W); expect(asks.length).toBeGreaterThan(0)
    for (const l of asks) { const on = d.shifts.some(s => s.staff_member_id === l.staff_id && s.start_time.slice(0, 10) >= l.start_date && s.start_time.slice(0, 10) <= l.end_date); expect(d.warnings.some(w => w.startsWith(l.staff_name + ' has asked for leave on')), l.staff_name).toBe(on) }
    const check = await checkWeek(BIZ, W, d.shifts, site); expect(check.breaches.filter(b => b.level === 'breach').map(b => b.text)).toEqual([])
    // ── the bar's own sum: people on, counted as the Shape tab counts them, plus open shifts whose hours span this one ──
    const made = await setBuildOpenings(BIZ, site, W, d.openings); expect(made.made).toBe(d.openings.length)
    const open = rowsOf('staff_shifts').filter(o => o.status === 'open' && !o.staff_member_id).map(o => ({ a: naiveWall(String(o.start_time), TZ), z: naiveWall(String(o.end_time), TZ) }))
    const need = await peopleNeeded(BIZ, W, { outletId: site }), short: string[] = []; let known = 0
    for (const n of need.days.filter(x => x.needs)) for (const c of hourCells(n.date, 6, 22, d.shifts, { date: n.date, hours: n.needs!.map(x => ({ hour: x.hour, people: x.people, role: null })), closed: null, why: null })) {
      known++; const up = open.filter(o => o.a.slice(0, 10) === n.date && +o.a.slice(11, 13) <= c.hour && +o.z.slice(11, 13) > c.hour).length
      if (c.on + up < c.need!) short.push(`${n.date} ${c.hour}:00 needs ${c.need}, has ${c.on} and ${up} open`)
    }
    expect(short).toEqual([]); expect(known).toBeGreaterThanOrEqual(70)
    expect(d.openings.every(o => o.start.endsWith(':00') && o.end.endsWith(':00') && (+o.end.slice(0, 2) || 24) - +o.start.slice(0, 2) >= 3 && o.start >= '06:00' && o.end <= '22:00')).toBe(true)
  }, 60_000)
})
it('someone their availability will not let near their hours is named, with why', async () => {
  const { BIZ, W, d: before } = await built('2027-02-10T01:00:00Z'), zara = rowsOf('staff_members').find(s => s.first_name === 'Zara')!
  for (const dow of [1, 2, 3]) rowsOf('staff_availability').push({ id: 'x' + dow, business_id: BIZ, staff_member_id: zara.id, day_of_week: dow, specific_date: null, unavailable_from: null, unavailable_until: null })
  const d = await draftRosterWeek(BIZ, W, { outletId: before.outlet_id }), said = d.warnings.find(w => w.startsWith('Zara'))
  expect(d.shifts.filter(s => s.staff_member_id === zara.id).reduce((n, s) => n + s.hours, 0)).toBeLessThan(20)
  expect(said).toMatch(/^Zara Haddad is on [\d.]+ hours, less than the 22 in their contract\. .*[Nn]ot available on Mon, Tue, Wed/)
}, 60_000)
it('the page’s own alerts are the server’s, word for word, on a real week with a short night and a shift on leave', async () => {
  const { BIZ, W, d, shop } = await built('2027-02-10T01:00:00Z'), site = d.outlet_id!, away = shop.tables.staff_leave.find((l: J) => l.status === 'approved' && l.start_date <= add(W, 6) && l.end_date >= W)
  // Off at 10 on Sunday night, in the week before this one, and on at 6 on Monday. Somebody else has the short night inside the week.
  const late = shop.tables.pos_rosters.at(-1).shifts.find((s: J) => s.start_time.startsWith(add(W, -1)) && s.end_time.slice(11) === '22:00:00')
  const a = d.shifts.find(s => s.staff_member_id !== late.staff_member_id && s.end_time.slice(11) >= '20:00' && s.start_time.slice(0, 10) < add(W, 6))!, day = add(a.start_time.slice(0, 10), 1), odd = (o: J) => ({ ...a, ...o }) as typeof a
  const shifts = [...d.shifts.filter(s => !(s.staff_member_id === a.staff_member_id && s.start_time.startsWith(day))), odd({ id: 'short-night', start_time: day + 'T06:00:00', end_time: day + 'T12:00:00' }), odd({ id: 'on-leave', staff_member_id: away.staff_id, start_time: W + 'T09:00:00', end_time: W + 'T11:00:00', break_minutes: 0 })]
  shifts.splice(0, shifts.length, ...shifts.filter(s => !(s.staff_member_id === late.staff_member_id && s.start_time.startsWith(W))), odd({ id: 'sunday-night', staff_member_id: late.staff_member_id, start_time: W + 'T06:00:00', end_time: W + 'T12:00:00' }))
  const line = await loadDayLine(BIZ, W, site, { owner: true, pay: true }), server = (await checkWeek(BIZ, W, shifts, site)).breaches.filter(b => QUICK.includes(b.kind)), key = (l: typeof server) => l.map(b => [b.shift_id, b.kind, b.level, b.text].join('|')).sort()
  const quick = quickBreaches(shifts, line); expect(key(quick)).toEqual(key(server))
  expect(quick.some(b => b.shift_id === 'short-night' && b.kind === 'rest')).toBe(true); expect(quick.some(b => b.shift_id === 'sunday-night' && b.kind === 'rest')).toBe(true); expect(quick.some(b => b.shift_id === 'on-leave' && b.kind === 'on_leave')).toBe(true)
  const old = { kind: 'certificate', shift_id: a.id } as never, gone = { kind: 'certificate', shift_id: 'taken-off' } as never, stale = { kind: 'rest', shift_id: a.id } as never
  expect(meanwhile([], [old, gone, stale], shifts)).toEqual([old])
  expect(quickBreaches(shifts, { ...line, check: { ...line.check, awards: undefined } })).toEqual([])
}, 60_000)
it('a driver’s licence or a paper Aria does not know, out of date, keeps nobody off the build; a forklift licence and a visa do', async () => {
  const { BIZ, W, d: before } = await built('2027-02-10T01:00:00Z'), id = (n: string) => rowsOf('staff_members').find(s => s.first_name === n)!.id, out = (n: string, document_type: string, document_name: string) => rowsOf('staff_documents').push({ id: 'p' + n, business_id: BIZ, staff_id: id(n), document_type, document_name, expiry_date: '2027-01-01' })
  out('Zara', 'drivers_licence', "Driver's licence"); out('Kit', 'other', 'Work visa'); out('Mei', 'other', 'Uniform agreement'); out('Tom', 'other', 'Forklift licence')
  const d = await draftRosterWeek(BIZ, W, { outletId: before.outlet_id }), on = (n: string) => d.shifts.some(s => s.staff_member_id === id(n))
  expect(['Zara', 'Kit', 'Mei', 'Tom', 'Al'].map(on)).toEqual([true, false, true, false, false])
  expect(d.warnings).toContainEqual(expect.stringMatching(/^Kit Hollis was left off: their Work visa ran out on /))
  // Put on by hand, the check says both, and the owner's "certificate has run out" stop holds the publish for the visa and not for the licence.
  const day = add(W, 1), hand = (n: string) => ({ ...d.shifts[0], id: 'by-hand-' + n, staff_member_id: id(n), staff_name: n, start_time: day + 'T09:00:00', end_time: day + 'T13:00:00', break_minutes: 0 })
  const said = (await checkWeek(BIZ, W, [hand('Zara'), hand('Kit')], before.outlet_id)).breaches.filter(b => b.kind === 'certificate'); expect(said.map(b => [b.shift_id, b.level]).sort()).toEqual([['by-hand-Kit', 'breach'], ['by-hand-Zara', 'check']])
  expect(stopped(said, { block_lapsed: true, block_rest: false, block_over_38: false, block_training: false }).map(b => b.shift_id)).toEqual(['by-hand-Kit'])
}, 60_000)
describe('the open shifts a build leaves', () => {
  const o = (start: string, date = '2027-02-16') => ({ date, start, end: '19:00', break_minutes: 0, area_id: null })
  it('building again replaces the list, undoing puts the old one back, the owner’s own is never touched, and one somebody asked for stays', async () => {
    const { BIZ, W, d } = await built('2027-02-10T01:00:00Z'), site = d.outlet_id!; rowsOf('staff_shifts').push({ id: 'mine', business_id: BIZ, outlet_id: site, staff_member_id: null, status: 'open', ai_generated: false, start_time: '2027-02-16T05:00:00.000Z', end_time: '2027-02-16T08:00:00.000Z', break_minutes: 0 })
    const live = () => rowsOf('staff_shifts').filter(s => s.status === 'open' && s.ai_generated === true).map(s => naiveWall(String(s.start_time), TZ).slice(0, 16)).sort(), theirs = () => rowsOf('staff_shifts').filter(s => s.status === 'open' && s.ai_generated !== true).length, was = theirs()
    expect(await setBuildOpenings(BIZ, site, W, [o('16:00'), o('16:00'), o('11:00')])).toEqual({ made: 3, removed: 0, before: [] })
    const again = await setBuildOpenings(BIZ, site, W, [o('16:00'), o('12:00')]); expect(again).toMatchObject({ made: 1, removed: 2 }); expect(live()).toEqual(['2027-02-16T12:00', '2027-02-16T16:00'])
    await setBuildOpenings(BIZ, site, W, again.before); expect(live()).toEqual(['2027-02-16T11:00', '2027-02-16T16:00', '2027-02-16T16:00']); expect(theirs()).toBe(was)
    const asked = rowsOf('staff_shifts').find(s => s.status === 'open' && s.ai_generated === true)!; rowsOf('shift_swaps').push({ id: 'q', business_id: BIZ, status: 'pending', notes: JSON.stringify({ kind: 'claim', shift: { shift_id: asked.id } }) })
    await setBuildOpenings(BIZ, site, W, []); expect(live()).toHaveLength(1)
  }, 60_000)
  it('staff are not shown them while the week is a draft, and are once it is out', async () => {
    const { BIZ, W, d } = await built('2027-02-10T01:00:00Z'), site = d.outlet_id!; await setBuildOpenings(BIZ, site, W, [o('16:00')])
    const seen = async () => (await loadTeamDays(BIZ, W, add(W, 6), TZ)).open.filter(x => x.built).map(x => !!x.unseen); expect(await seen()).toEqual([true])
    rowsOf('pos_rosters').push({ id: 'r', business_id: BIZ, outlet_id: site, week_start: W, shifts: [], published: false, status: 'draft' }); expect(await seen()).toEqual([true])
    Object.assign(rowsOf('pos_rosters').at(-1)!, { published: true, status: 'published', published_at: '2027-02-10T02:00:00Z' }); expect(await seen()).toEqual([false])
  }, 60_000)
  it('on screen a build, its Undo and its Redo are at once what is stored a moment later: Undo leaves none of them', async () => {
    const { BIZ, W, d } = await built('2027-02-10T01:00:00Z'), site = d.outlet_id!, now = async () => (await loadDayLine(BIZ, W, site, { owner: true, pay: true }, new Date(), { needs: false })).open, words = (l: Awaited<ReturnType<typeof now>>) => l.map(x => `${x.start} ${x.end} ${!!x.built}`).sort()
    rowsOf('staff_shifts').push({ id: 'mine', business_id: BIZ, outlet_id: site, staff_member_id: null, status: 'open', ai_generated: false, start_time: '2027-02-16T05:00:00.000Z', end_time: '2027-02-16T08:00:00.000Z', break_minutes: 0 })
    const before = await now(); expect(before).toHaveLength(1); expect(d.openings.length).toBeGreaterThan(3)
    const step = async (list: Parameters<typeof setBuildOpenings>[3]) => { const screen = openAfter(await now(), list); const r = await setBuildOpenings(BIZ, site, W, list); expect(words(screen)).toEqual(words(await now())); return { screen, before: r.before } }
    const up = await step(d.openings); expect(up.screen).toHaveLength(1 + d.openings.length)
    const undone = await step(up.before); expect(undone.screen.map(x => x.id)).toEqual(['mine'])
    await step(d.openings)
    // One somebody has asked for, and one staff can already see, stay in both.
    const asked = (await now()).find(x => x.built)!; rowsOf('shift_swaps').push({ id: 'q', business_id: BIZ, requester_id: d.shifts[0].staff_member_id, shift_date: W, status: 'pending', created_at: '2027-02-10T01:00:00Z', notes: JSON.stringify({ v: 1, kind: 'claim', shift: { shift_id: asked.id, week_start: W, start: asked.start, end: asked.end, role: null }, peer: 'none' }) })
    expect((await step([])).screen.map(x => x.id).sort()).toEqual([asked.id, 'mine'].sort())
    rowsOf('pos_rosters').push({ id: 'r', business_id: BIZ, outlet_id: site, week_start: W, shifts: [], published: true, status: 'published', published_at: '2027-02-10T02:00:00Z' }); vi.setSystemTime(new Date('2027-02-10T03:00:00Z'))
    rowsOf('shift_swaps').length = 0; expect((await step([])).screen).toHaveLength(2)
  }, 60_000)
  it('the grid’s answer and the needs’ answer together are the whole day line, and the first says the needs are still to come', async () => {
    const { BIZ, W, d } = await built('2027-02-10T01:00:00Z'), who = { owner: true, pay: true }, at = new Date(), whole = await loadDayLine(BIZ, W, d.outlet_id, who, at), grid = await loadDayLine(BIZ, W, d.outlet_id, who, at, { needs: false }), n = await loadLineNeeds(BIZ, W, d.outlet_id, at)
    expect(grid.needs_waiting).toBe(true); expect(grid.needs.every(x => x.hours === null)).toBe(true); expect(n.needs.some(x => x.hours?.length)).toBe(true)
    const { needs_waiting: _w, ...rest } = grid; expect({ ...rest, needs: n.needs, check: { ...grid.check, shortest_hours: n.shortest_hours } }).toEqual(whole)
  }, 60_000)
  it('over a week that is already out: new ones wait for the next publish, ones staff can see stay up and are not opened twice, and dropping the changes drops only what waits', async () => {
    const { BIZ, W, d } = await built('2027-02-10T01:00:00Z'), site = d.outlet_id!, row: J = { id: 'r', business_id: BIZ, outlet_id: site, week_start: W, shifts: [], published: true, status: 'published', published_at: '2027-02-10T02:00:00Z' }
    const list = async () => (await loadTeamDays(BIZ, W, add(W, 6), TZ)).open.filter(x => x.built).map(x => `${x.start_time.slice(11, 16)} ${x.unseen ? 'waits' : 'seen'}`)
    await setBuildOpenings(BIZ, site, W, [o('16:00'), o('11:00')]); rowsOf('pos_rosters').push(row); expect(await list()).toEqual(['11:00 seen', '16:00 seen'])
    vi.setSystemTime(new Date('2027-02-10T03:00:00Z')); expect(await setBuildOpenings(BIZ, site, W, [o('16:00'), o('13:00')])).toMatchObject({ made: 1, removed: 0 }); expect(await list()).toEqual(['11:00 seen', '13:00 waits', '16:00 seen'])
    await setBuildOpenings(BIZ, site, W, []); expect(await list()).toEqual(['11:00 seen', '16:00 seen'])
    await setBuildOpenings(BIZ, site, W, [o('13:00')]); row.published_at = '2027-02-10T04:00:00Z'; Object.assign(rowsOf('pos_rosters').find(r => r.id === 'r')!, row); expect(await list()).toEqual(['11:00 seen', '13:00 seen', '16:00 seen'])
    // A build after that counts what staff can already see as on offer.
    const again = await draftRosterWeek(BIZ, W, { outletId: site }), plain = d.openings.filter(x => x.date === '2027-02-16' && x.start === '16:00').length; expect(plain).toBeGreaterThan(0); expect(again.openings.filter(x => x.date === '2027-02-16').length).toBeLessThan(d.openings.filter(x => x.date === '2027-02-16').length)
  }, 60_000)
})
