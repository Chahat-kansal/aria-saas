import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 2 — manager permissions, through the real route handlers, against the fake database.
 * Off by default; granted and taken back by the owner only; enforced in the route; every use recorded first; never on your own record.
 *
 * MUTATION CHECK (RUN-TEAM-3.md): dropping the isOwn() check in leave/[id] turned "never their own leave" red.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('./team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: vi.fn(async () => null) }))

import { reset, rowsOf, state } from './team3-fake-db'
import { GET as permGet, PUT as permPut } from '@/app/api/staff/permissions/route'
import { PATCH as leavePatch } from '@/app/api/staff/leave/[id]/route'
import { GET as leaveList } from '@/app/api/staff/leave/route'
import { GET as calendarGet, POST as calendarPost } from '@/app/api/staff/leave/calendar/route'
import { GET as reviewGet, POST as reviewPost } from '@/app/api/staff/timesheets/review/route'
import { PATCH as sheetPatch } from '@/app/api/staff/timesheets/[id]/route'
import { GET as rosterGet, POST as rosterPost } from '@/app/api/staff/roster/route'
import { GET as ratesGet, POST as ratesPost } from '@/app/api/staff/members/[id]/pay-rates/route'
import { POST as payPost } from '@/app/api/staff/payroll/route'
import { GET as manageGet } from '@/app/api/staff/manage/route'
import { PUT as balancePut } from '@/app/api/staff/leave/balances/route'
import { sendSMS } from '@/lib/clicksend'

type Handler = (req: Request, ctx?: unknown) => Promise<Response>
const call = async (h: unknown, method: string, body?: unknown, ctx?: unknown, url = 'http://t/x') => {
  const res = await (h as Handler)(new Request(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), ctx)
  return { status: res.status, json: await res.json() as Record<string, unknown> }
}
const as = (id: string) => { state.user = { id } }
const MIA = '00000000-0000-4000-8000-00000000aaaa', SAM = '00000000-0000-4000-8000-00000000bbbb'
const L_SAM = '00000000-0000-4000-8000-0000000000f1', L_MIA = '00000000-0000-4000-8000-0000000000f2', L_OTHER = '00000000-0000-4000-8000-0000000000f3'
const T_SAM = '00000000-0000-4000-8000-0000000000e1', T_MIA = '00000000-0000-4000-8000-0000000000e2'
const grant = (permission: string, on = true) => { as('u-owner'); return call(permPut, 'PUT', { staff_member_id: MIA, permission, on }) }

beforeEach(() => {
  vi.mocked(sendSMS).mockClear()
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, industry: 'cafe', business_state: 'VIC' }],
    staff_members: [
      { id: MIA, business_id: 'b1', user_id: 'u-mia', first_name: 'Mia', last_name: 'Chen', position: 'Supervisor', status: 'active', portal_enabled: true, employment_type: 'casual', pay_rate_cents: 3500, custom_fields: {}, updated_at: '2026-12-01T00:00:00Z' },
      { id: SAM, business_id: 'b1', user_id: 'u-sam', first_name: 'Sam', last_name: 'Ortiz', position: 'Barista', status: 'active', portal_enabled: true, employment_type: 'casual', pay_rate_cents: 3200, custom_fields: {}, updated_at: '2026-12-01T00:00:00Z' },
    ],
    staff_leave: [
      { id: L_SAM, business_id: 'b1', staff_id: SAM, leave_type: 'unpaid', start_date: '2027-01-11', end_date: '2027-01-12', days_taken: 2, status: 'pending' },
      { id: L_MIA, business_id: 'b1', staff_id: MIA, leave_type: 'unpaid', start_date: '2027-01-18', end_date: '2027-01-18', days_taken: 1, status: 'pending' },
      { id: L_OTHER, business_id: 'b2', staff_id: 'x', leave_type: 'unpaid', start_date: '2027-01-18', end_date: '2027-01-18', days_taken: 1, status: 'pending' },
    ],
    pos_timesheets: [
      { id: T_SAM, business_id: 'b1', staff_member_id: SAM, staff_name: 'Sam Ortiz', clock_in: '2026-12-14T22:00:00Z', clock_out: '2026-12-15T02:00:00Z', break_minutes: 0, break_type: 'unpaid', hours_worked: 4, pay_rate_cents: 3200, approved: false, status: 'pending', allowances: [] },
      { id: T_MIA, business_id: 'b1', staff_member_id: MIA, staff_name: 'Mia Chen', clock_in: '2026-12-15T22:00:00Z', clock_out: '2026-12-16T02:00:00Z', break_minutes: 0, break_type: 'unpaid', hours_worked: 4, pay_rate_cents: 3500, approved: false, status: 'pending', allowances: [] },
    ],
  })
})

describe('everything is off until the owner switches it on', () => {
  it('a staff login with nothing granted is refused by every owner route', async () => {
    as('u-mia')
    expect((await call(reviewGet, 'GET', undefined, undefined, 'http://t/x?week_start=2026-12-14')).status).toBe(403)
    expect((await call(reviewPost, 'POST', { week_start: '2026-12-14', ids: [T_SAM] })).status).toBe(403)
    expect((await call(sheetPatch, 'PATCH', { approved: true }, { params: { id: T_SAM } })).status).toBe(403)
    expect((await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_SAM } })).status).toBe(403)
    expect((await call(leaveList, 'GET')).status).toBe(403)
    expect((await call(calendarGet, 'GET')).status).toBe(403)
    expect((await call(rosterGet, 'GET', undefined, undefined, 'http://t/x?week_start=2026-12-14')).status).toBe(403)
    expect((await call(rosterPost, 'POST', { week_start: '2026-12-14', shifts: [] })).status).toBe(403)
    expect((await call(ratesGet, 'GET', undefined, { params: { id: SAM } })).status).toBe(403)
    expect((await call(payPost, 'POST', { period_start: '2026-12-14', period_end: '2026-12-20' })).status).toBe(403)
    expect(rowsOf('pos_timesheets').every(t => t.approved === false)).toBe(true)
    expect(rowsOf('staff_leave').every(l => l.status === 'pending')).toBe(true)
    expect((await call(manageGet, 'GET')).json.permissions).toEqual([])
  })
  it('nobody signed in is 401, and a login that belongs to no business is refused too', async () => {
    state.user = null
    expect((await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_SAM } })).status).toBe(401)
    as('u-stranger')
    expect((await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_SAM } })).status).toBe(404)
    expect((await call(reviewPost, 'POST', { week_start: '2026-12-14', ids: [T_SAM] })).status).toBe(400)
  })
})

describe('only the owner grants, and takes back', () => {
  it('a manager cannot grant anything, to themselves or anyone', async () => {
    as('u-mia')
    expect((await call(permPut, 'PUT', { staff_member_id: MIA, permission: 'run_pay', on: true })).status).toBe(403)
    expect((await call(permGet, 'GET')).status).toBe(403)
    expect((await call(calendarPost, 'POST', { action: 'add_blackout', from: '2027-01-01', to: '2027-01-02' })).status).toBe(403)
  })
  it('the owner’s switch is recorded, works at once, and stops working when taken back', async () => {
    expect((await grant('approve_leave')).json).toMatchObject({ ok: true, permissions: ['approve_leave'] })
    expect(rowsOf('audit_logs')[0]).toMatchObject({ action: 'team.permission_changed', user_id: 'u-owner', resource_id: MIA })
    as('u-mia')
    expect((await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_SAM } })).status).toBe(200)
    await grant('approve_leave', false)
    as('u-mia')
    expect((await call(leaveList, 'GET')).status).toBe(403)
    as('u-owner')
    const seen = await call(permGet, 'GET')
    expect((seen.json.log as Array<{ who: string; what: string }>).map(l => `${l.who}: ${l.what}`)).toEqual(expect.arrayContaining(['You: Let Mia Chen approve leave', 'Mia Chen: Approved leave 2027-01-11 to 2027-01-12', 'You: Stopped letting Mia Chen approve leave']))
  })
  it('an unknown permission name is refused, not stored', async () => {
    as('u-owner')
    expect((await call(permPut, 'PUT', { staff_member_id: MIA, permission: 'change_pay', on: true })).status).toBe(400)
  })
})

describe('approve leave', () => {
  beforeEach(async () => { await grant('approve_leave') })
  it('records who and when, and writes the decision as that manager', async () => {
    as('u-mia')
    const r = await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_SAM } })
    expect(r.status).toBe(200)
    expect(rowsOf('staff_leave').find(l => l.id === L_SAM)).toMatchObject({ status: 'approved', approved_by: 'u-mia' })
    const used = rowsOf('audit_logs').find(a => a.action === 'team.permission_used')!
    expect(used).toMatchObject({ user_id: 'u-mia', resource_id: L_SAM })
    expect(used.metadata).toMatchObject({ permission: 'approve_leave', by_name: 'Mia Chen', by_staff_member_id: MIA })
  })
  it('never their own leave', async () => {
    as('u-mia')
    const r = await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_MIA } })
    expect(r.status).toBe(403)
    expect(r.json.error).toMatch(/cannot do this for yourself/)
    expect(rowsOf('staff_leave').find(l => l.id === L_MIA)!.status).toBe('pending')
  })
  it('a decision only: no editing days, dates or who it is for', async () => {
    as('u-mia')
    expect((await call(leavePatch, 'PATCH', { status: 'approved', days_taken: 0 }, { params: { id: L_SAM } })).status).toBe(403)
    expect((await call(leavePatch, 'PATCH', { status: 'cancelled' }, { params: { id: L_SAM } })).status).toBe(403)
    expect((await call(leavePatch, 'PATCH', { status: 'declined' }, { params: { id: L_SAM } })).status).toBe(200)   // "declined" is stored as rejected
    expect(rowsOf('staff_leave').find(l => l.id === L_SAM)!.status).toBe('rejected')
  })
  it('another business’s request does not exist for them', async () => {
    as('u-mia')
    expect((await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_OTHER } })).status).toBe(404)
    expect(rowsOf('staff_leave').find(l => l.id === L_OTHER)!.status).toBe('pending')
  })
  it('if the use cannot be recorded, it is not done', async () => {
    as('u-mia')
    state.fail = (t, op) => (t === 'audit_logs' && op === 'insert' ? 'audit_logs is down' : null)
    const r = await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_SAM } })
    expect(r.status).toBe(500)
    expect(rowsOf('staff_leave').find(l => l.id === L_SAM)!.status).toBe('pending')
  })
  it('does not open any other door', async () => {
    as('u-mia')
    expect((await call(reviewPost, 'POST', { week_start: '2026-12-14', ids: [T_SAM] })).status).toBe(403)
    expect((await call(payPost, 'POST', { period_start: '2026-12-14', period_end: '2026-12-20' })).status).toBe(403)
    expect((await call(balancePut, 'PUT', { staff_member_id: SAM, leave_type: 'annual', days: 99 })).status).toBe(403)   // owner only (was 400 "No business" before the 23 Dec owner gate)
    expect(rowsOf('staff_leave_balances')).toHaveLength(0)
  })
})

describe('approve timesheets', () => {
  beforeEach(async () => { await grant('approve_timesheets') })
  it('approves other people’s clean sheets and leaves their own for the owner', async () => {
    as('u-mia')
    const r = await call(reviewPost, 'POST', { week_start: '2026-12-14', ids: [T_SAM, T_MIA] })
    expect(r.json).toMatchObject({ approved: 1, held: 1 })
    expect(rowsOf('pos_timesheets').find(t => t.id === T_SAM)).toMatchObject({ approved: true, approved_by: 'u-mia', status: 'approved' })
    expect(rowsOf('pos_timesheets').find(t => t.id === T_MIA)!.approved).toBe(false)
    expect(rowsOf('audit_logs').filter(a => a.action === 'team.permission_used')).toHaveLength(1)
  })
  it('cannot edit or approve their own sheet one at a time either', async () => {
    as('u-mia')
    expect((await call(sheetPatch, 'PATCH', { approved: true }, { params: { id: T_MIA } })).status).toBe(403)
    expect((await call(sheetPatch, 'PATCH', { approved: true }, { params: { id: T_SAM } })).status).toBe(200)
  })
  it('wage figures are blank until "see pay rates" is switched on as well', async () => {
    as('u-mia')
    const hidden = await call(reviewGet, 'GET', undefined, undefined, 'http://t/x?week_start=2026-12-14')
    expect((hidden.json.sheets as Array<{ pay_cents: number | null }>).every(s => s.pay_cents === null)).toBe(true)
    expect((await call(ratesGet, 'GET', undefined, { params: { id: SAM } })).status).toBe(403)
    await grant('see_pay_rates')
    as('u-mia')
    const shown = await call(reviewGet, 'GET', undefined, undefined, 'http://t/x?week_start=2026-12-14')
    expect((shown.json.sheets as Array<{ pay_cents: number | null }>).some(s => (s.pay_cents ?? 0) > 0)).toBe(true)
    expect((await call(ratesGet, 'GET', undefined, { params: { id: SAM } })).status).toBe(200)
  })
})

describe('pay', () => {
  it('no permission lets a manager change a pay rate, their own included', async () => {
    for (const p of ['approve_timesheets', 'approve_leave', 'edit_roster', 'see_pay_rates', 'run_pay']) await grant(p)
    as('u-mia')
    for (const id of [MIA, SAM]) expect((await call(ratesPost, 'POST', { hourly_rate_dollars: 99, rate_type: 'default' }, { params: { id } })).status).toBe(403)   // owner only (was 400 before the 23 Dec owner gate)
    expect(rowsOf('staff_pay_rates')).toHaveLength(0)
    expect(rowsOf('staff_members').map(m => m.pay_rate_cents)).toEqual([3500, 3200])
  })
  it('the owner is unaffected: same routes, nothing extra recorded', async () => {
    as('u-owner')
    expect((await call(leavePatch, 'PATCH', { status: 'approved' }, { params: { id: L_SAM } })).status).toBe(200)
    expect((await call(reviewPost, 'POST', { week_start: '2026-12-14', ids: [T_SAM, T_MIA] })).json).toMatchObject({ approved: 2 })
    expect(rowsOf('audit_logs')).toHaveLength(0)
  })
})
