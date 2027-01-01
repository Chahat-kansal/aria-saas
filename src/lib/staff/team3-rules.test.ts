import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 parity rows 4, 8, 19, 24 and 27 — cover rules, what the auto-built week puts first, the owner's own stops, and swaps
 * that settle themselves. Every one is off until the owner sets it, so the first test of each is that nothing changed.
 * MUTATION CHECK: see RUN-TEAM-3.md.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: false }) }))

import { reset, rowsOf, state } from './team3-fake-db'
import { loadCoverHours, saveCover } from './cover-rules'
import { coverShortfalls, toHours, toRules } from './cover-rules-words'
import { scheduleWeek, type ScheduleInput } from './scheduler'
import { draftRosterWeek } from './scheduler-load'
import { answerRequest } from './shift-requests-store'
import { saveTeamRules } from './team-rules'
import { whyNotFree } from './who-is-free'
import { POST as publish } from '@/app/api/staff/roster/publish/route'
import { POST as check } from '@/app/api/staff/roster/check/route'
import { GET, POST } from '@/app/api/staff/rules/route'

const SAM = '22222222-2222-4222-8222-222222222222', MIA = '33333333-3333-4333-8333-333333333333', WEEK = '2026-12-14'
type J = Record<string, any>
const shift = (id: string, who: string, day: string, a: string, b: string, x: J = {}) => ({ id, staff_member_id: who, staff_name: who === SAM ? 'Sam Ortiz' : 'Mia Chen', start_time: `${day}T${a}:00`, end_time: `${day}T${b}:00`, break_minutes: 0, role: null, status: 'scheduled', ...x })
const post = async (f: (r: Request) => Promise<Response> | Response, b: J) => { const r = await f(new Request('http://t', { method: 'POST', body: JSON.stringify(b) })); return { status: r.status, j: await r.json() as J } }
const roster = (shifts: unknown[], published = true) => { rowsOf('pos_rosters').push({ id: 'r1', business_id: 'b1', outlet_id: 'o1', week_start: WEEK, published, status: published ? 'published' : 'draft', shifts, updated_at: 'x' }) }
const p = { business_id: 'b1', status: 'active', end_date: null, position: 'Barista', employment_type: 'casual', pay_rate_cents: 3500, portal_enabled: true, updated_at: 'x', custom_fields: {}, date_of_birth: null }

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-14T01:00:00Z'), toFake: ['Date'] })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip', industry: 'cafe', business_state: 'VIC' }],
    pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Fitzroy', is_default: true, is_active: true }, { id: 'zz', business_id: 'b2', name: 'Theirs', is_default: true, is_active: true }],
    staff_members: [{ ...p, id: SAM, first_name: 'Sam', last_name: 'Ortiz' }, { ...p, id: MIA, first_name: 'Mia', last_name: 'Chen', pay_rate_cents: 2900 }],
    pos_rosters: [], pos_timesheets: [], pos_sales: [], staff_shifts: [], staff_documents: [], training_certificates: [], staff_leave: [], staff_availability: [], shift_swaps: [], pos_staffing_rules: [], staff_areas: [], staff_skills: [], business_hours: [1, 2, 3, 4, 5].map(d => ({ business_id: 'b1', day_of_week: d, open_time: '08:00', close_time: '14:00', is_closed: false })),
  })
})

describe('people needed by hour', () => {
  const two = { days: [1, 2], from: 7, to: 9, min: 2, role: 'Barista' }
  it('reads back what was saved, joins days that match, and takes the bigger number where two overlap', () => {
    expect(toRules(toHours([two]))).toEqual([two])
    expect(toRules(toHours([{ ...two, days: [1] }, { days: [1], from: 8, to: 10, min: 3, role: null }]))).toEqual([{ days: [1], from: 7, to: 8, min: 2, role: 'Barista' }, { days: [1], from: 8, to: 9, min: 3, role: 'Barista' }, { days: [1], from: 9, to: 10, min: 3, role: null }])
  })
  it('saves without deleting: a rule taken away is zeroed, and one put back reuses its row', async () => {
    await saveCover('b1', 'o1', [two]); expect(rowsOf('pos_staffing_rules')).toHaveLength(4)
    await saveCover('b1', 'o1', []); expect(toRules(await loadCoverHours('b1', 'o1'))).toEqual([]); expect(rowsOf('pos_staffing_rules')).toHaveLength(4)
    await saveCover('b1', 'o1', [two]); expect(rowsOf('pos_staffing_rules')).toHaveLength(4); expect(toRules(await loadCoverHours('b1', 'o1'))).toEqual([two])
    expect(state.log.some(l => l.op === 'delete')).toBe(false)
  })
  it('says when, how many, and who is missing; and is quiet when it is met', () => {
    const rules = toHours([two]), can = (id: string) => id === SAM
    const on = (...s: J[]) => coverShortfalls([WEEK], s as never, rules, can).map(x => x.text)
    expect(on(shift('a', SAM, WEEK, '07:00', '12:00'))).toEqual(['Mon 14 Dec, 7 am to 9 am: 1 person on at times, and you asked for 2.'])
    expect(on(shift('a', SAM, WEEK, '07:00', '12:00'), shift('b', MIA, WEEK, '08:00', '12:00'))).toEqual(['Mon 14 Dec, 7 am to 8 am: 1 person on at times, and you asked for 2.'])
    expect(on(shift('a', SAM, WEEK, '07:00', '12:00'), shift('b', MIA, WEEK, '07:00', '12:00'))).toEqual([])
    // Alone for the first quarter hour is alone.
    expect(on(shift('a', SAM, WEEK, '07:00', '12:00'), shift('b', MIA, WEEK, '07:15', '12:00'))).toEqual(['Mon 14 Dec, 7 am to 8 am: 1 person on at times, and you asked for 2.'])
    expect(on(shift('a', SAM, WEEK, '07:00', '08:00'), shift('b', MIA, WEEK, '07:00', '12:00'), shift('c', 'x', WEEK, '08:00', '12:00'))).toEqual(['Mon 14 Dec, 8 am to 9 am: at times nobody on is down for Barista, which you asked for.'])
    expect(on(shift('a', SAM, '2026-12-15', '07:00', '12:00'))[0]).toContain('Nobody is rostered on Mon 14 Dec')
  })
  it('reaches the roster check and the auto-built week, and another business’s site is refused', async () => {
    expect((await post(POST, { action: 'cover', outlet_id: 'zz', rules: [two] })).status).toBe(404)
    expect((await post(POST, { action: 'cover', outlet_id: 'o1', rules: [{ days: [2], from: 10, to: 12, min: 2, role: null }] })).status).toBe(200)
    const r = await post(check, { week_start: WEEK, shifts: [shift('a', SAM, '2026-12-15', '08:00', '14:00')] })
    expect(r.j.breaches.filter((b: J) => b.kind === 'cover').map((b: J) => b.text)).toEqual(['Tue 15 Dec, 10 am to noon: 1 person on at times, and you asked for 2.'])
    const w = await draftRosterWeek('b1', WEEK, { minCover: 1 }), tue = w.shifts.filter(s => s.start_time.startsWith('2026-12-15')), wed = w.shifts.filter(s => s.start_time.startsWith('2026-12-16'))
    expect([tue.length, wed.length]).toEqual([2, 1])
  })
})

describe('what the auto-built week puts first', () => {
  const base: ScheduleInput = { weekStart: WEEK, timezone: 'Australia/Melbourne', state: 'VIC', awards: ['restaurant'], staff: [{ id: SAM, name: 'Sam', employment_type: 'casual' }, { id: MIA, name: 'Mia', employment_type: 'casual' }], hours: [1, 2, 3, 4, 5].map(d => ({ day_of_week: d, open_time: '08:00', close_time: '14:00', is_closed: false })) as never, unavailable: [], leave: [], sales: { byDowHour: {}, tradedDays: {} }, minCover: 1 }
  const count = (i: Partial<ScheduleInput>) => { const w = scheduleWeek({ ...base, ...i }); return [SAM, MIA].map(id => w.shifts.filter(s => s.staff_member_id === id).length) }
  it('leaves the ordinary week as it was', () => { expect(count({ priority: { kind: 'balanced' } })).toEqual(count({})) })
  it('puts the cheapest on first, and someone with no rate last', () => {
    expect(count({ priority: { kind: 'lowest_cost', hourCents: { [SAM]: 4000, [MIA]: 3000 } } })).toEqual([0, 5]); expect(count({ priority: { kind: 'lowest_cost', hourCents: { [SAM]: 4000 } } })).toEqual([5, 0])
  })
  it('levels the hours, counting work already booked', () => {
    const booked = [{ staff_member_id: SAM, start_time: '2026-12-19T08:00', end_time: '2026-12-19T18:00' }]
    expect(count({ priority: { kind: 'equal_hours' }, booked })).toEqual([2, 3])
  })
  it('puts on who usually works that weekday', () => {
    const w = scheduleWeek({ ...base, priority: { kind: 'past_pattern', worked: { [SAM]: { 2: 7 }, [MIA]: { 1: 8 } } } }), who = (d: string) => w.shifts.find(s => s.start_time.startsWith(d))?.staff_member_id
    expect([who('2026-12-14'), who('2026-12-15')]).toEqual([MIA, SAM])
  })
  it('is what Generate uses once chosen, priced at award rates', async () => {
    await saveTeamRules('b1', { schedule_priority: 'lowest_cost' })
    const w = await draftRosterWeek('b1', '2026-12-21', { minCover: 1 })
    expect(new Set(w.shifts.map(s => s.staff_member_id))).toEqual(new Set([MIA])); expect(w.reasoning).toContain('lowest wage cost')
  })
})

describe('the owner’s own stops', () => {
  const lapse = () => rowsOf('staff_documents').push({ id: 'd1', business_id: 'b1', staff_id: SAM, document_type: 'food_safety', document_name: 'Food safety', expiry_date: '2026-12-10', uploaded_at: '2025-01-01' })
  const week = { week_start: WEEK, shifts: [shift('a', SAM, '2026-12-16', '08:00', '12:00')] }
  it('publishes as before while they are off', async () => { lapse(); expect((await post(publish, week)).status).toBe(200) })
  it('refuses to publish, says why, and saves nothing', async () => {
    lapse(); await saveTeamRules('b1', { block_lapsed: true })
    const r = await post(publish, week); expect(r.status).toBe(409); expect(r.j.error).toMatch(/your own roster rules.*Sam Ortiz.*ran out/); expect(rowsOf('pos_rosters')).toHaveLength(0)
    expect((await post(publish, { ...week, shifts: [shift('a', MIA, '2026-12-16', '08:00', '12:00')] })).status).toBe(200)
  })
  it('a renewed certificate is not a lapse', async () => {
    lapse(); rowsOf('staff_documents').push({ ...rowsOf('staff_documents')[0], id: 'd2', expiry_date: '2028-12-10' }); await saveTeamRules('b1', { block_lapsed: true })
    expect((await post(publish, week)).status).toBe(200)
  })
  it('stops too little rest and more than 38 hours only when each is on', async () => {
    const long = { week_start: WEEK, shifts: ['14', '15', '16', '17'].map((d, i) => shift('s' + i, SAM, '2026-12-' + d, '08:00', '18:00')) }, late = { week_start: WEEK, shifts: [shift('a', SAM, '2026-12-15', '16:00', '23:00'), shift('b', SAM, '2026-12-16', '06:00', '10:00')] }
    await saveTeamRules('b1', { block_rest: true }); expect((await post(publish, late)).status).toBe(409); expect((await post(publish, long)).status).toBe(200)
    await saveTeamRules('b1', { block_rest: false, block_over_38: true }); expect((await post(publish, long)).status).toBe(409)
  })
  it('counts the whole week, less breaks, for a swap or cover; and does not tell colleagues what is missing', () => {
    const c = { shifts: ['14', '15', '16', '17'].map((d, i) => ({ id: 's' + i, staff_member_id: SAM, start_time: `2026-12-${d}T08:00:00`, end_time: `2026-12-${d}T17:30:00`, break_minutes: 30 })), leave: [], unavailable: [], max_week_hours: 38 }
    expect(whyNotFree(SAM, '2026-12-19T09:00:00', '2026-12-19T11:30:00', c, [], 30)).toBeNull(); expect(whyNotFree(SAM, '2026-12-19T09:00:00', '2026-12-19T12:00:00', c, [], 30)).toMatch(/past 38 hours/)
    expect(whyNotFree(SAM, '2026-12-22T09:00:00', '2026-12-22T17:00:00', c)).toBeNull()
    expect(whyNotFree(SAM, '2026-12-19T09:00:00', '2026-12-19T11:00:00', { ...c, lapsed: new Map([[SAM, '2026-12-10']]) })).toBe("isn't cleared to work that day")
  })
})

describe('swaps that settle themselves', () => {
  const ask = (x: J = {}) => { roster([shift('a', SAM, '2026-12-16', '08:00', '12:00', { role: 'Barista', ...x })]); rowsOf('shift_swaps').push({ id: '44444444-4444-4444-8444-444444444444', business_id: 'b1', requester_id: MIA === x.staff_member_id ? MIA : SAM, target_id: MIA, shift_date: '2026-12-16', status: 'pending', created_at: 'x', notes: JSON.stringify({ v: 1, kind: 'offer', peer: 'waiting', message: null, shift: { shift_id: 'a', break_minutes: 0, week_start: WEEK, start: '2026-12-16T08:00:00', end: '2026-12-16T12:00:00', role: x.role ?? 'Barista' } }) }) }
  const say = () => answerRequest('b1', MIA, '44444444-4444-4444-8444-444444444444', 'yes'), who = () => ((rowsOf('pos_rosters')[0].shifts as J[]).find(s => s.id === 'a') as J).staff_member_id
  it('waits for the owner while the rule is off', async () => { ask(); expect(await say()).toEqual({ ok: true }); expect(who()).toBe(SAM); expect(rowsOf('shift_swaps')[0].status).toBe('pending') })
  it('goes through when it costs no more than the owner said, and is logged', async () => {
    ask(); await saveTeamRules('b1', { swap_auto: true, swap_auto_max_cents: 0 }); expect(await say()).toEqual({ ok: true, went_through: true })
    expect(who()).toBe(MIA); expect(rowsOf('shift_swaps')[0].status).toBe('approved'); expect(rowsOf('audit_logs').some(l => l.action === 'team.swap_by_rule')).toBe(true)
  })
  it.each([['it costs more', () => { rowsOf('staff_members')[1].pay_rate_cents = 5000 }], ['the wage is not known', () => { rowsOf('staff_members')[1].pay_rate_cents = null }], 
    ['it cannot be logged', () => { state.fail = (t, op) => (t === 'audit_logs' && op === 'insert' ? 'down' : null) }]])('waits for the owner when %s', async (_w, go) => {
    ask(); await saveTeamRules('b1', { swap_auto: true, swap_auto_max_cents: 500 }); go(); expect(await say()).toEqual({ ok: true }); expect(who()).toBe(SAM); expect(rowsOf('shift_swaps')[0].status).toBe('pending')
  })
  // TEAM-8 — these two used to be said yes to and then waited for the owner. Bar 10: only people who have what the job needs and stay inside the rules may take a
  // shift, so the yes itself is refused, in the colleague's own words, and nothing moves.
  it.each([['they are not down for the job', () => { rowsOf('staff_members')[1].position = 'Kitchen hand' }],
    ['they would pass 38 hours', () => { (rowsOf('pos_rosters')[0].shifts as J[]).push(...['14', '15', '17', '18'].map((d, i) => shift('m' + i, MIA, '2026-12-' + d, '08:00', '17:00'))) }]])('a yes is refused when %s', async (_w, go) => {
    ask(); await saveTeamRules('b1', { swap_auto: true, swap_auto_max_cents: 500 }); go(); expect(await say()).toMatchObject({ ok: false, status: 409 }); expect(who()).toBe(SAM); expect(rowsOf('shift_swaps')[0].status).toBe('pending')
  })
})

describe('the rules page', () => {
  it('records a change to a standing rule before making it, and lists areas and jobs', async () => {
    state.fail = (t, op) => (t === 'audit_logs' && op === 'insert' ? 'down' : null); expect((await post(POST, { action: 'settings', swap_auto: true })).status).toBe(500); state.fail = null
    expect((await (await (GET as () => Promise<Response>)()).json()).rules.swap_auto).toBe(false)
    expect((await post(POST, { action: 'area', id: null, name: 'Bar', on: true })).status).toBe(200); expect((await post(POST, { action: 'area', id: null, name: 'Bar', on: true })).status).toBe(409)
    const d = await (await (GET as () => Promise<Response>)()).json() as J; expect(d.areas.map((a: J) => a.name)).toEqual(['Bar']); expect(d.jobs).toEqual(['Barista'])
  })
})

describe('MS-OFF-SWITCH: on and then off through the owner’s own route', () => {
  const set = async (x: J) => expect((await post(POST, { action: 'settings', ...x })).status).toBe(200), ID = '44444444-4444-4444-8444-444444444444'
  const swap = async () => {
    rowsOf('pos_rosters').length = 0; rowsOf('shift_swaps').length = 0; roster([shift('a', SAM, '2026-12-16', '08:00', '12:00', { role: 'Barista' })])
    rowsOf('shift_swaps').push({ id: ID, business_id: 'b1', requester_id: SAM, target_id: MIA, shift_date: '2026-12-16', status: 'pending', created_at: '2026-12-13T00:00:00Z', notes: JSON.stringify({ v: 1, kind: 'offer', peer: 'waiting', message: null, shift: { shift_id: 'a', break_minutes: 0, week_start: WEEK, start: '2026-12-16T08:00:00', end: '2026-12-16T12:00:00', role: 'Barista' } }) })
    const r = await answerRequest('b1', MIA, ID, 'yes'); return { r, who: ((rowsOf('pos_rosters')[0].shifts as J[])[0]).staff_member_id }
  }
  it('swaps', async () => {
    await set({ swap_auto: true, swap_auto_max_cents: 0 }); const on = await swap(); expect(on, JSON.stringify(on)).toMatchObject({ r: { ok: true, went_through: true }, who: MIA })
    await set({ swap_auto: false }); const off = await swap(); expect(off).toEqual({ r: { ok: true }, who: SAM }); expect(rowsOf('shift_swaps')[0].status).toBe('pending')
  })
  it('the stops', async () => {
    rowsOf('staff_documents').push({ id: 'd1', business_id: 'b1', staff_id: SAM, document_type: 'food_safety', document_name: 'Food safety', expiry_date: '2026-12-10', uploaded_at: '2025-01-01' })
    const week = { week_start: WEEK, shifts: [shift('a', SAM, '2026-12-16', '08:00', '12:00')] }
    await set({ block_lapsed: true }); expect((await post(publish, week)).status).toBe(409); await set({ block_lapsed: false }); expect((await post(publish, week)).status).toBe(200)
  })
})
