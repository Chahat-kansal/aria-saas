import { beforeEach, describe, expect, it, vi } from 'vitest'
/** TEAM-3 parity rows 110, 111, 113, 138, 142 and 165 — people records. MUTATION CHECK: see RUN-TEAM-3.md. */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
const limit = vi.hoisted(() => ({ asked: 0, allowed: true }))
vi.mock('@/lib/billing/enforce-limits', () => ({ checkLimit: async (x: { current: number }) => { limit.asked = x.current; return { allowed: limit.allowed, reason: 'Your plan covers 5 staff.' } } }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: false }) }))

import { reset, rowsOf } from './team3-fake-db'
import { ratesStale } from './award-rules'
import { dueDates, normalisePeople } from './people'
import { timekeeping } from './report-data'
import { planImport, readDate } from './staff-import'
import { createRequest } from './shift-requests-store'
import { saveTeamRules } from './team-rules'
import { POST as importPost } from '@/app/api/staff/import/route'
import { GET as people, POST as change } from '@/app/api/staff/people/route'
import { POST as publish } from '@/app/api/staff/roster/publish/route'
import { POST as check } from '@/app/api/staff/roster/check/route'

const SAM = '22222222-2222-4222-8222-222222222222', MIA = '33333333-3333-4333-8333-333333333333', WEEK = '2026-12-14'
type J = Record<string, any>
const post = async (f: (r: Request) => Promise<Response> | Response, b: J) => { const r = await f(new Request('http://t', { method: 'POST', body: JSON.stringify(b) })); return { status: r.status, j: await r.json() as J } }
const shift = (id: string, who: string, day: string, a: string, b: string) => ({ id, staff_member_id: who, staff_name: who === SAM ? 'Sam Ortiz' : 'Mia Chen', start_time: `${day}T${a}:00`, end_time: `${day}T${b}:00`, break_minutes: 0, role: null, status: 'scheduled' })
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T01:00:00Z'), toFake: ['Date'] }); limit.allowed = true
  const p = { business_id: 'b1', status: 'active', end_date: null, start_date: '2025-01-01', position: 'Barista', employment_type: 'casual', pay_rate_cents: 3500, portal_enabled: true, custom_fields: {}, date_of_birth: null, visa_expiry_date: null, updated_at: 'x' }
  reset({ businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip', industry: 'cafe', business_state: 'VIC' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Fitzroy', is_default: true, is_active: true }], staff_members: [{ ...p, id: SAM, first_name: 'Sam', last_name: 'Ortiz', mobile: '0400 111 222' }, { ...p, id: MIA, first_name: 'Mia', last_name: 'Chen' }],
    pos_rosters: [], pos_timesheets: [], staff_shifts: [], staff_documents: [], training_certificates: [], staff_leave: [], staff_availability: [], shift_swaps: [], agent_settings: [], team_kudos: [], training_courses: [], training_enrolments: [], pos_staffing_rules: [], pos_sales: [] })
})

describe('bringing a team across', () => {
  const csv = 'First name,Last name,Mobile,Job,Type,Hourly rate,Start date,TFN,Bank account,Shoe size\nPriya,Shah,0411 222 333,Barista,Casual,$32.50,03/02/2026,123456789,999,8\nBo,,0411,Cook,Casual,30,,,,\nSam,Ortiz,,Barista,Casual,33,,,,\nLee,Tran,,,Zero hours,3,13/25/2026,,,\nX,Same,+61 400 111 222,,,,,,,'
  it('reads what it can, day first, and says what it could not', () => {
    const p = planImport(csv, [{ name: 'Sam Ortiz', email: null, mobile: '0400 111 222' }], '2026-12-16')
    expect(p.rows[0].person).toEqual({ first_name: 'Priya', last_name: 'Shah', position: 'Barista', employment_type: 'casual', personal_email: null, mobile: '0411 222 333', start_date: '2026-02-03', date_of_birth: null, pay_rate_cents: 3250 })
    expect(p.rows.map(r => r.problem)).toEqual([null, 'Needs a first and a last name.', 'Already on your team, so left as they are.', null, 'Already on your team, so left as they are.'])
    expect(p.rows[3].person).toMatchObject({ pay_rate_cents: null, start_date: null, employment_type: 'casual', position: 'Team member' }); expect(p.rows[3].notes).toHaveLength(3)
    expect(p.refused).toEqual(['TFN', 'Bank account']); expect(p.ignored).toEqual(['Shoe size']); expect(readDate('31/02/2026')).toBeNull()
  })
  it('reads "Ortiz, Sam" and a paste straight from a spreadsheet', () => { expect(planImport('Employee\tRole\nChen, Mia\tCook', [], '2026-12-16').rows[0]).toMatchObject({ name: 'Mia Chen', person: { position: 'Cook' } }) })
  it('looks first, then adds everyone at once with no private numbers', async () => {
    expect((await post(importPost, { csv, confirm: false })).j.plan.rows).toHaveLength(5); expect(rowsOf('staff_members')).toHaveLength(2)
    expect((await post(importPost, { csv, confirm: true })).j).toEqual({ ok: true, added: 2 }); expect(limit.asked).toBe(3)
    expect(JSON.stringify(rowsOf('staff_members'))).not.toMatch(/123456789|"999"/); expect((await post(importPost, { csv, confirm: true })).status).toBe(400)   // the same file twice adds nobody twice
  })
  it('keeps to the plan’s limit', async () => { limit.allowed = false; expect((await post(importPost, { csv, confirm: true })).status).toBe(403); expect(rowsOf('staff_members')).toHaveLength(2) })
})

describe('pausing someone', () => {
  it('takes them off the roster list, reminds the owner, and brings them back', async () => {
    expect((await post(change, { action: 'pause', staff_member_id: SAM, back_on: '2026-12-16' })).status).toBe(400)
    expect((await post(change, { action: 'pause', staff_member_id: SAM, back_on: '2027-02-01' })).status).toBe(200); expect(rowsOf('staff_members')[0].status).toBe('on_leave')
    const d = await (await (people as () => Promise<Response>)()).json() as J, sam = d.people.find((x: J) => x.id === SAM); expect(sam.paused).toBe(true); expect(sam.file.dates[0]).toMatchObject({ on: '2027-02-01' })
    expect((await post(change, { action: 'pause', staff_member_id: SAM, back_on: null })).status).toBe(409); expect((await post(change, { action: 'unpause', staff_member_id: SAM })).status).toBe(200); expect(rowsOf('staff_members')[0].status).toBe('active')
  })
})

describe('dates and rates', () => {
  it('reminds about a visa from 30 days before, and keeps saying so after', () => {
    const p = { id: SAM, name: 'Sam', start_date: null, date_of_birth: null, employment_type: 'casual' }, due = (visa_ends: string) => dueDates([{ ...p, visa_ends }], normalisePeople(null), null, '2026-12-16', 7).map(x => x.kind)
    expect(due('2027-01-14')).toEqual(['visa']); expect(due('2027-01-20')).toEqual([]); expect(due('2026-11-01')).toEqual(['visa'])
  })
  it('says the award rates are old only once a 1 July has passed', () => { expect(ratesStale('2027-06-30')).toBeNull(); expect(ratesStale('2027-07-01')).toMatch(/before the yearly change on 1 July 2027/) })
})

describe('the last eight weeks', () => {
  it('counts on time, late and no clock-in, for that person only', async () => {
    const sheet = (id: string, who: string, a: string) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: 'x', clock_in: a, clock_out: new Date(Date.parse(a) + 3600_000).toISOString(), break_minutes: 0, break_type: 'unpaid', approved: false, allowances: null })
    rowsOf('pos_rosters').push({ id: 'r', business_id: 'b1', outlet_id: 'o1', week_start: WEEK, published: true, status: 'published', shifts: [shift('a', SAM, '2026-12-14', '08:00', '12:00'), shift('b', SAM, '2026-12-15', '08:00', '12:00'), shift('c', SAM, '2026-12-16', '06:00', '10:00'), shift('d', SAM, '2026-12-18', '08:00', '12:00'), shift('e', MIA, '2026-12-14', '08:00', '12:00')] })
    rowsOf('pos_timesheets').push(sheet('1', SAM, '2026-12-13T21:00:00Z'), sheet('2', SAM, '2026-12-14T21:20:00Z'))
    expect(await timekeeping('b1', SAM)).toBe('rostered for 3 shifts. On time for 1, more than 5 minutes late for 1, no clock-in for 1 (they may have worked and forgotten).')
    rowsOf('pos_timesheets').length = 0; expect(await timekeeping('b1', SAM)).toContain('cannot say who was on time')
  })
})

describe('a must-do course not finished', () => {
  const week = { week_start: WEEK, shifts: [shift('a', SAM, '2026-12-18', '08:00', '12:00')] }, give = (x: J = {}) => { rowsOf('training_courses').push({ id: 'c1', business_id: 'b1', title: 'Food safety', is_mandatory: true, status: 'published' }); rowsOf('training_enrolments').push({ id: 'e1', business_id: 'b1', course_id: 'c1', staff_member_id: SAM, status: 'assigned', ...x }) }
  it('is said in the roster check, and stops a publish only when the owner says so', async () => {
    give(); expect((await post(check, week)).j.breaches.find((b: J) => b.kind === 'training').text).toContain('has not finished “Food safety”'); expect((await post(publish, week)).status).toBe(200)
    await saveTeamRules('b1', { block_training: true }); expect((await post(publish, week)).status).toBe(409)
    rowsOf('training_enrolments')[0].status = 'complete'; expect((await post(publish, week)).status).toBe(200)
  })
  it('does not stop someone who was never given it', async () => { give({ staff_member_id: MIA }); await saveTeamRules('b1', { block_training: true }); expect((await post(publish, week)).status).toBe(200) })
  it('keeps them off open shifts while the stop is on', async () => {
    give(); rowsOf('staff_shifts').push({ id: 'o', business_id: 'b1', staff_member_id: null, start_time: '2026-12-18T21:00:00Z', end_time: '2026-12-19T01:00:00Z', status: 'open', break_minutes: 0, role: null, outlet_id: null })
    expect((await createRequest('b1', SAM, { kind: 'claim', shift_id: 'o' })).ok).toBe(true); rowsOf('shift_swaps').length = 0; await saveTeamRules('b1', { block_training: true })
    expect(await createRequest('b1', SAM, { kind: 'claim', shift_id: 'o' })).toMatchObject({ ok: false, error: expect.stringContaining("isn't cleared") })
  })
})
