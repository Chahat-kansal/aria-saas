import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
/**
 * TEAM-2 — clock rules and questions, job lists, the calendar address, and installing. Against the small test database.
 * MUTATION CHECKS (each red, see RUN-TEAM-2.md): hold up a tap made with no signal; let a rule refuse for good; a split shift counted as a
 * short night; keep an answer to a question nobody asked; a health question accepted; a list given to someone who can't come; a tick lost
 * when the owner saves the week; an old calendar address still working; an empty calendar when the roster cannot be read; restart mid-tap.
 */
vi.mock('@/lib/supabase-admin', async () => { const m = await import('./test-db'); return { supabaseAdmin: { from: m.from, storage: m.storage } } })
vi.mock('@/lib/supabase-server', async () => { const m = await import('./test-db'); return { createServerSupabaseClient: () => ({ from: m.from }) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('./shift-requests-store', async o => ({ ...(await o<typeof import('./shift-requests-store')>()), awardRestHours: async () => 10 }))
import { answerEntry, normaliseRules, questionProblem, ruleLines, RULES_OFF, type ClockRules } from './clock-rules'
import { CLOCK_DEFAULTS } from './clock-checks'
import { punch } from './clock-punch'
import { installWay, mayRestart } from './install'
import { dayProgress, jobsOn, normaliseLists, type JobList } from './job-lists'
import { feedFor, makeFeed, stopFeed } from './roster-feed'
import { applyAnswer, carryAnswers } from './shift-answers'
import { readTeamSettings, saveWorkRules } from './team-settings'
import { B, db, seed, type Row } from './test-db'
import type { ShiftEntry } from './roster'

const NOW = new Date('2026-12-23T03:00:00Z')   // Wed 23 Dec, 2 pm in Melbourne
const shift = (id: string, staff: string, start: string, end: string, more: Partial<ShiftEntry> = {}) => ({ id, staff_member_id: staff, staff_name: staff, staff_color: '#000000', outlet_id: null, area_id: null, area_name: null, role: 'Barista', start_time: start, end_time: end, break_minutes: 30, hours: 6, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: true, status: 'scheduled', ...more }) as ShiftEntry
const publish = (shifts: ShiftEntry[], bid: string = B) => { db.t.pos_rosters = [{ business_id: bid, week_start: '2026-12-21', shifts, published: true, status: 'published' }] }
const who = { business_id: B, staff_member_id: 's1' }, tap = (p: Partial<Parameters<typeof punch>[1]>, at: string, r: Partial<ClockRules>) => punch(who, { action: 'in', source: 'phone', ...p }, CLOCK_DEFAULTS, new Date(at), { ...RULES_OFF, ...r })
const id = (n: number) => `${n}1111111-1111-4111-8111-111111111111`
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: NOW }) })
afterAll(() => { vi.useRealTimers() })
beforeEach(() => { seed(); db.down = ''; Object.assign(db.t, { pos_rosters: [], staff_shifts: [], pos_timesheets: [], agent_settings: [] }) })

describe('rules at the clock', () => {
  it('nothing is on by default, and with nothing on the tap goes through', async () => {
    expect(normaliseRules(undefined)).toEqual(RULES_OFF)
    publish([shift('a', 's1', '2026-12-23T16:00:00', '2026-12-23T22:00:00')])
    expect(await tap({ client_id: id(1) }, '2026-12-23T03:00:00Z', {})).toMatchObject({ ok: true })
  })
  it('two hours early: told when they can, and nothing is saved until they say why', async () => {
    publish([shift('a', 's1', '2026-12-23T16:00:00', '2026-12-23T22:00:00')])
    const r = await tap({ client_id: id(1) }, '2026-12-23T03:00:00Z', { early_minutes: 10 })
    expect(r).toMatchObject({ ok: false, status: 409, error: 'Your shift starts at 16:00. You can clock in from 15:50.', stop: { kind: 'early' } })
    expect(db.t.pos_timesheets).toEqual([])
    expect(await tap({ client_id: id(1), anyway: 'Kim asked me to come early' }, '2026-12-23T03:01:00Z', { early_minutes: 10 })).toMatchObject({ ok: true })
    // The time recorded is the time they started, not the rostered time.
    expect(db.t.pos_timesheets[0].clock_in).toBe('2026-12-23T03:01:00.000Z')
    expect(ruleLines(db.t.pos_timesheets[0].allowances)).toEqual([{ kind: 'rule', text: 'Clocked in 1h 59m before the rostered start. They said: “Kim asked me to come early”' }])
  })
  it('inside the window, or with no shift near, nothing is said', async () => {
    publish([shift('a', 's1', '2026-12-23T14:05:00', '2026-12-23T22:00:00')])
    expect(await tap({ client_id: id(1) }, '2026-12-23T03:00:00Z', { early_minutes: 10 })).toMatchObject({ ok: true })
    db.t.pos_timesheets = []; db.t.pos_rosters = []
    expect(await tap({ client_id: id(2) }, '2026-12-23T03:00:00Z', { early_minutes: 0 })).toMatchObject({ ok: true })
  })
  it('a short night is said; a second shift on the same day is not one', async () => {
    const last = (start: string, end: string): Row => ({ id: 'x', business_id: B, staff_member_id: 's1', clock_in: start, clock_out: end, allowances: [] })
    db.t.pos_timesheets = [last('2026-12-22T06:00:00Z', '2026-12-22T12:00:00Z')]   // Tue 5 pm to 11 pm
    expect(await tap({ client_id: id(1) }, '2026-12-22T19:00:00Z', { rest: true })).toMatchObject({ ok: false, stop: { kind: 'rest' }, error: 'You finished at 23:00, 7h ago. Your workplace asks for 10 hours off between shifts, which is until 09:00. Check with your manager before you start.' })
    db.t.pos_timesheets = [last('2026-12-22T20:00:00Z', '2026-12-23T00:00:00Z')]   // Wed 7 am to 11 am
    expect(await tap({ client_id: id(2) }, '2026-12-23T03:00:00Z', { rest: true })).toMatchObject({ ok: true })
  })
  it('back early from a break: said with the time it ends, counting breaks already taken', async () => {
    publish([shift('a', 's1', '2026-12-23T12:00:00', '2026-12-23T20:00:00')])
    const sheet = (breaks: Row[]): Row => ({ id: 'x', business_id: B, staff_member_id: 's1', clock_in: '2026-12-23T01:00:00.000Z', clock_out: null, break_minutes: 0, pay_rate_cents: 3000, allowances: breaks })
    db.t.pos_timesheets = [sheet([{ type: 'break', start: '2026-12-23T02:48:00.000Z', end: null }])]
    expect(await tap({ action: 'break_end' }, '2026-12-23T03:00:00Z', { full_break: true })).toMatchObject({ ok: false, error: 'Your break is 30 minutes and you have had 12. It finishes at 14:18.' })
    expect(await tap({ action: 'break_end', anyway: 'Queue out the door' }, '2026-12-23T03:00:00Z', { full_break: true })).toMatchObject({ ok: true })
    db.t.pos_timesheets = [sheet([{ type: 'break', start: '2026-12-23T01:30:00.000Z', end: '2026-12-23T01:50:00.000Z' }, { type: 'break', start: '2026-12-23T02:48:00.000Z', end: null }])]
    expect(await tap({ action: 'break_end' }, '2026-12-23T03:00:00Z', { full_break: true })).toMatchObject({ ok: true })
  })
  it('a tap made with no signal is never held up, and a rule that cannot be read holds nobody up', async () => {
    publish([shift('a', 's1', '2026-12-23T16:00:00', '2026-12-23T22:00:00')])
    expect(await tap({ client_id: id(1), device_at: '2026-12-23T02:00:00Z' }, '2026-12-23T03:00:00Z', { early_minutes: 0 })).toMatchObject({ ok: true, offline: true })
    db.t.pos_timesheets = []; db.down = 'pos_rosters'
    expect(await tap({ client_id: id(2) }, '2026-12-23T03:00:00Z', { early_minutes: 0 })).toMatchObject({ ok: true })
  })
  it('a lost reply sent again is the same record, not a new telling-off', async () => {
    publish([shift('a', 's1', '2026-12-23T16:00:00', '2026-12-23T22:00:00')])
    await tap({ client_id: id(1), anyway: 'Asked to' }, '2026-12-23T03:00:00Z', { early_minutes: 0 })
    expect(await tap({ client_id: id(1) }, '2026-12-23T03:00:09Z', { early_minutes: 0 })).toMatchObject({ ok: true, already: true })
  })
})

describe('questions at the clock', () => {
  const rules = normaliseRules({ ask_out: [{ id: 'q1', text: 'Did you get your break?', ok: 'yes' }, { id: 'q2', text: 'Is anything broken?', ok: 'no' }] })
  it('keeps answers to questions being asked, and tells the owner only the ones they want to hear', () => {
    const e = answerEntry(rules, 'out', 'T', { q1: 'no', q2: 'no', q9: 'yes' })
    expect(e?.list).toEqual([{ q: 'Did you get your break?', a: 'no', off: true }, { q: 'Is anything broken?', a: 'no', off: false }])
    expect(ruleLines([e])).toEqual([{ kind: 'answer', text: 'Answered no to “Did you get your break?” when they clocked out.' }])
    expect(answerEntry(rules, 'in', 'T', { q1: 'no' })).toBeNull(); expect(answerEntry(rules, 'out', 'T', null)).toBeNull()
  })
  it('a question about health is not accepted, and one that got in is dropped', () => {
    for (const t of ['Are you feeling sick today?', 'Were you injured at work?', 'Any COVID symptoms?', 'Are you pregnant?', 'Did you hurt yourself?']) expect(questionProblem(t)).toMatch(/health/)
    for (const t of ['Did you get your break?', 'Is anything broken?', 'Have you washed your hands?']) expect(questionProblem(t)).toBeNull()
    expect(normaliseRules({ ask_in: [{ id: 'a', text: 'Do you have a fever?', ok: 'no' }] }).ask_in).toEqual([])
  })
})

describe('job lists', () => {
  const lists: JobList[] = normaliseLists([{ id: 'L1', name: 'Opening', when: 'open', items: [{ id: 'i1', title: 'Lights on' }, { id: 'i2', title: 'Count the till' }] }, { id: 'L2', name: 'Closing', when: 'close', items: [{ id: 'i3', title: 'Lock up' }] }])
  const early = shift('a', 's1', '2026-12-23T07:00:00', '2026-12-23T13:00:00', { tasks: [{ id: 't1', title: 'Order milk', done_at: null }] }), late = shift('b', 's2', '2026-12-23T12:00:00', '2026-12-23T18:00:00'), mid = shift('c', 's3', '2026-12-23T09:00:00', '2026-12-23T15:00:00')
  const day = [early, late, mid]
  it('opening goes to the first in, closing to the last out, and typed jobs stay', () => {
    expect(day.map(s => jobsOn(s, day, lists).map(t => t.title))).toEqual([['Order milk', 'Lights on', 'Count the till'], ['Lock up'], []])
  })
  it('someone who said they can’t come does not hold the list', () => {
    const away = { ...early, declined_at: '2026-12-22T00:00:00Z' }
    expect(jobsOn(mid, [away, late, mid], lists).map(t => t.title)).toEqual(['Lights on', 'Count the till'])
    expect(jobsOn(away, [away, late, mid], lists).map(t => t.title)).toEqual(['Order milk'])
  })
  it('a tick is saved on the shift, survives the owner saving the week, and does not follow the shift to someone else', () => {
    const ticked = applyAnswer(day, 'a', 's1', { kind: 'task', task_id: 'i1', done: true }, 'T1', lists)
    if ('error' in ticked) throw new Error(ticked.error)
    expect(ticked[0].tasks?.map(t => [t.title, t.done_at])).toEqual([['Order milk', null], ['Lights on', 'T1'], ['Count the till', null]])
    expect(dayProgress(ticked, lists)).toEqual([{ list_id: 'L1', name: 'Opening', who: 's1', done: 1, of: 2, left: ['Count the till'] }, { list_id: 'L2', name: 'Closing', who: 's2', done: 0, of: 1, left: ['Lock up'] }])
    const saved = carryAnswers(ticked, day, { wasPublished: true, at: 'T2' })   // the owner's page was opened before the tick
    expect(saved[0].tasks?.find(t => t.id === 'i1')).toMatchObject({ done_at: 'T1', list: 'L1' })
    expect(jobsOn(saved[0], saved, lists).filter(t => t.id === 'i1')).toHaveLength(1)
    const moved = carryAnswers(ticked, [{ ...ticked[0], staff_member_id: 's3' }], { wasPublished: true, at: 'T2' })
    expect(moved[0].tasks).toEqual([{ id: 't1', title: 'Order milk', done_at: null }])
    expect(applyAnswer(day, 'b', 's2', { kind: 'task', task_id: 'i1', done: true }, 'T1', lists)).toEqual({ error: 'That job is no longer on your shift.' })
  })
  it('saving lists leaves the other settings alone', async () => {
    await saveWorkRules(B, { rules: { early_minutes: 5 } }); await saveWorkRules(B, { lists })
    const s = await readTeamSettings(B); expect(s.job_lists).toEqual(lists); expect(s.clock_rules.early_minutes).toBe(5); expect(s.clock).toEqual(CLOCK_DEFAULTS)
  })
})

describe('shifts in a phone calendar', () => {
  const V = '00000000-0000-4000-8000-0000000000b1', S = '00000000-0000-4000-8000-0000000000a1', K = '00000000-0000-4000-8000-0000000000a2'
  beforeEach(() => {
    db.t.businesses = [{ id: V, name: 'Sip', user_id: 'o' }]; db.t.staff_members = [S, K].map(i => ({ id: i, business_id: V, first_name: 'X', last_name: 'Y', status: 'active', portal_enabled: true, custom_fields: {}, updated_at: null }))
    publish([shift('a', S, '2026-12-24T09:00:00', '2026-12-24T15:00:00', { notes: 'Boss says $30' }), shift('b', K, '2026-12-25T09:00:00', '2026-12-25T15:00:00'), shift('c', S, '2026-12-26T09:00:00', '2026-12-26T15:00:00', { declined_at: 'T' })], V)
  })
  const make = async () => { const r = await makeFeed(V, S); if ('error' in r) throw new Error(r.error); return r.token }
  it('holds only this person’s published shifts, at the venue’s time, with no pay, note or other name', async () => {
    const ics = (await feedFor(await make()))!
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(ics).toContain('DTSTART:20261223T220000Z'); expect(ics).toContain('DTEND:20261224T040000Z'); expect(ics).toContain('SUMMARY:Shift at Sip'); expect(ics).not.toMatch(/\$|Boss/)
    db.t.pos_rosters[0].published = false; db.t.pos_rosters[0].status = 'draft'
    expect(await feedFor(await make())).not.toContain('VEVENT')
  })
  it('a new address ends the old one; turning it off, leaving, or losing the login ends it too', async () => {
    const one = await make(), two = await make()
    expect(await feedFor(one)).toBeNull(); expect(await feedFor(two)).toContain('VCALENDAR'); expect(JSON.stringify(db.t.staff_members)).not.toContain(two.split('.')[2])
    db.t.staff_members[0].status = 'terminated'; expect(await feedFor(two)).toBeNull(); db.t.staff_members[0].status = 'active'
    db.t.staff_members[0].portal_enabled = false; expect(await feedFor(two)).toBeNull(); db.t.staff_members[0].portal_enabled = true
    expect(await stopFeed(V, S)).toBeNull(); expect(await feedFor(two)).toBeNull()
    for (const bad of ['', 'x', `${V}.${S}.${'0'.repeat(48)}`]) expect(await feedFor(bad)).toBeNull()
  })
  it('a roster that cannot be read is an error, never an empty calendar', async () => {
    const t = await make(); db.down = 'pos_rosters'
    await expect(feedFor(t)).rejects.toThrow()
    const { GET } = await import('@/app/api/public/staff-calendar/[token]/route'), res = await GET(new Request('http://x'), { params: { token: t } })
    expect(res.status).toBe(503)
  })
})

describe('answers that must be fresh', () => {
  it('the notices job and the calendar address tell Next not to keep what the database said', async () => {
    // Next keeps the reads of a GET-only route that touches no cookies, `force-dynamic` or not (seen in the browser run: a stopped address still answered).
    expect((await import('@/app/api/public/staff-calendar/[token]/route')).fetchCache).toBe('force-no-store')
    expect((await import('@/app/api/cron/staff-notices/route')).fetchCache).toBe('force-no-store')
  })
})

describe('installing, and the tablet that never closes', () => {
  const p = { standalone: false, prompt: false, touchMac: false }, iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605 Version/18 Mobile Safari/604'
  it('says the right thing for each phone', () => {
    expect(installWay({ ...p, ua: iphone })).toBe('safari'); expect(installWay({ ...p, ua: iphone.replace('Version/18', 'CriOS/130') })).toBe('open_safari'); expect(installWay({ ...p, ua: 'Macintosh Version/18 Safari', touchMac: true })).toBe('safari')
    expect(installWay({ ...p, ua: 'Android Chrome', prompt: true })).toBe('button'); expect(installWay({ ...p, ua: 'Android Firefox' })).toBe('menu'); expect(installWay({ ...p, ua: iphone, standalone: true })).toBe('installed')
  })
  it('restarts only in the small hours, idle, sent and connected', () => {
    const ok = { open_ms: 21 * 3600_000, venue_hour: 3, someone_open: false, waiting: 0, online: true }
    expect(mayRestart(ok)).toBe(true)
    for (const no of [{ open_ms: 3600_000 }, { venue_hour: 7 }, { someone_open: true }, { waiting: 1 }, { online: false }]) expect(mayRestart({ ...ok, ...no })).toBe(false)
  })
})
