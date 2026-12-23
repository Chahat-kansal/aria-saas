import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 8 — people. The promise under test: a private note stays with the owner, a person sees only what was shared, no
 * health detail is kept, and leaving records what the law asks for.
 * MUTATION CHECK (RUN-TEAM-3.md): dropping the shared filter in sharedWith turned a test red.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async (_d: unknown, u: string) => (u === 'u-owner' ? 'b1' : null) }))

import { reset, rowsOf, state } from './team3-fake-db'
import { dueDates, EMPTY_FILE, healthWords, makesLoop, normalisePeople, orgTree } from './people'
import { GET, POST } from '@/app/api/staff/people/route'
import { GET as mine, POST as say } from '@/app/api/staff/portal/checkins/route'

const SAM = '22222222-2222-4222-8222-222222222222', MIA = '33333333-3333-4333-8333-333333333333'
type J = Record<string, any>
const own = async (b: J) => { state.user = { id: 'u-owner' }; const r = await POST(new Request('http://t', { method: 'POST', body: JSON.stringify({ staff_member_id: SAM, ...b }) })); return { status: r.status, j: await r.json() as J } }
const view = async () => { state.user = { id: 'u-owner' }; return await (await GET(new Request('http://t'))).json() as J }
const sams = async () => { state.user = { id: 'u-sam' }; return await (await mine(new Request('http://t'))).json() as J }
const sam = async () => (await view()).people.find((p: J) => p.id === SAM) as J

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T01:00:00Z'), toFake: ['Date'] })
  const base = { business_id: 'b1', status: 'active', end_date: null, portal_enabled: true, employment_type: 'casual', position: 'Barista', updated_at: 'x', custom_fields: {} }
  reset({ businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip' }], pos_outlets: [], team_kudos: [{ business_id: 'b1', from_staff_id: MIA, to_staff_id: SAM, shift_date: '2026-12-20' }, { business_id: 'b1', from_staff_id: MIA, to_staff_id: SAM, shift_date: '2026-10-01' }],
    staff_members: [{ ...base, id: SAM, user_id: 'u-sam', first_name: 'Sam', last_name: 'Ortiz', start_date: '2026-06-30', date_of_birth: '2008-12-29' }, { ...base, id: MIA, user_id: 'u-mia', first_name: 'Mia', last_name: 'Chen', start_date: '2025-01-05', date_of_birth: null }] })
})

describe('private stays private', () => {
  it('a person sees shared check-ins and goals, and nothing else, and none of it is on their own record', async () => {
    await own({ action: 'note', text: 'Argued with a supplier' })
    await own({ action: 'checkin', on: '2026-12-20', kind: 'checkin', went_well: 'Hidden one', work_on: '', next_on: null, share: false })
    await own({ action: 'checkin', on: '2026-12-22', kind: 'review', went_well: 'Great with regulars', work_on: 'Closing', next_on: '2027-01-20', share: true })
    await own({ action: 'goal', text: 'Secret goal', by: null, share: false }); await own({ action: 'goal', text: 'Learn latte art', by: '2027-02-01', share: true })
    const s = await sams(), t = JSON.stringify(s)
    expect(s.checkins.map((c: J) => c.went_well)).toEqual(['Great with regulars']); expect(s.goals.map((g: J) => g.text)).toEqual(['Learn latte art'])
    for (const x of ['supplier', 'Hidden', 'Secret']) expect(t).not.toContain(x)
    expect(JSON.stringify(rowsOf('staff_members'))).not.toMatch(/supplier|Hidden|latte/)
  })
  it('lets them answer their own shared check-in, not a hidden one and not someone else’s', async () => {
    await own({ action: 'checkin', on: '2026-12-22', kind: 'checkin', went_well: 'A', work_on: '', next_on: null, share: true }); await own({ action: 'checkin', on: '2026-12-23', kind: 'checkin', went_well: 'B', work_on: '', next_on: null, share: false })
    const f = (await sam()).file.checkins, post = async (u: string, id: string, text = 'Thanks') => { state.user = { id: u }; return (await say(new Request('http://t', { method: 'POST', body: JSON.stringify({ action: 'reply', id, text }) }))).status }
    expect(await post('u-sam', f[1].id)).toBe(404); expect(await post('u-mia', f[0].id)).toBe(404); expect(await post('u-sam', f[0].id, 'I have anxiety')).toBe(400); expect(await post('u-sam', f[0].id)).toBe(200)
    expect((await sam()).file.checkins[0].reply).toBe('Thanks')
  })
  it('keeps no health detail', async () => {
    expect((await own({ action: 'note', text: 'Off with a back injury' })).status).toBe(400); expect((await sam()).file.notes).toHaveLength(0)
    expect(healthWords('Was away on Friday')).toBeNull()
  })
})

describe('dates', () => {
  it('lists probation, check-ins, goals, birthdays and service, overdue ones first', () => {
    const p = { id: SAM, name: 'Sam', start_date: '2026-06-30', date_of_birth: '2008-12-29', employment_type: 'casual' }
    const doc = normalisePeople({ settings: { checkin_weeks: 4 }, people: { [SAM]: { ...EMPTY_FILE, probation: { ends: '2026-12-01', outcome: null }, checkins: [{ id: 'c', on: '2026-12-01', next_on: null }] } } })
    expect(dueDates([p], doc, false, '2026-12-24', 14).map(d => [d.on, d.kind])).toEqual([['2026-12-01', 'probation'], ['2026-12-29', 'checkin'], ['2026-12-29', 'birthday'], ['2026-12-30', 'service']])
    expect(dueDates([p], normalisePeople({}), null, '2026-12-24', 14).map(d => d.kind)).toEqual(['birthday'])   // size of business not said: no service date is made up
    expect(dueDates([{ ...p, date_of_birth: null, start_date: null }], normalisePeople({}), true, '2026-12-24', 400)).toEqual([])
  })
  it('counts thanks from the last 30 days, and says unknown when they cannot be read', async () => {
    expect((await sam()).thanks).toBe(1); state.fail = t => (t === 'team_kudos' ? 'down' : null); expect((await sam()).thanks).toBeNull()
  })
})

describe('who reports to whom', () => {
  it('refuses a loop, and still draws everyone if one is on file', async () => {
    expect((await own({ action: 'reports_to', boss: MIA })).status).toBe(200)
    const r = await own({ action: 'reports_to', staff_member_id: MIA, boss: SAM }); expect(r.status).toBe(400); expect(r.j.error).toMatch(/already above/)
    expect((await view()).org).toMatchObject([{ id: MIA, reports: [{ id: SAM }] }])
    const loop = [{ id: 'a', name: 'A', position: null, outlets: [], reports_to: 'b' }, { id: 'b', name: 'B', position: null, outlets: [], reports_to: 'a' }]
    expect(JSON.stringify(orgTree(loop)).match(/"id"/g)).toHaveLength(2); expect(makesLoop(loop, 'a', 'a')).toBe(true)
  })
})

describe('leaving', () => {
  const start = { action: 'leaving', last_day: '2026-12-24', how: 'They resigned', ended_by: 'Sam Ortiz' }
  it('needs how it ended and who ended it, then closes the record and the login, and keeps the row', async () => {
    expect((await own({ ...start, ended_by: '' })).status).toBe(400); expect((await own({ ...start, how: 'Dunno' })).status).toBe(400)
    await own(start); await own({ action: 'leaving_tick', index: 0, done: true }); expect((await sam()).file.leaving.list[0].done_on).toBe('2026-12-24')
    expect((await own({ action: 'leaving_finish' })).status).toBe(200)
    expect(rowsOf('staff_members')[0]).toMatchObject({ status: 'terminated', end_date: '2026-12-24', portal_enabled: false }); expect(rowsOf('staff_members')).toHaveLength(2)
    expect(rowsOf('audit_logs').at(-1)).toMatchObject({ action: 'team.left', metadata: { how: 'They resigned', ended_by: 'Sam Ortiz' } })
    expect((await view()).left).toMatchObject([{ id: SAM }])
  })
  it('not before the last day, and not when it cannot be logged', async () => {
    await own({ ...start, last_day: '2027-01-05' }); expect((await own({ action: 'leaving_finish' })).status).toBe(400)
    await own(start); state.fail = t => (t === 'audit_logs' ? 'down' : null); expect((await own({ action: 'leaving_finish' })).status).toBe(500); expect(rowsOf('staff_members')[0].status).toBe('active')
  })
})
