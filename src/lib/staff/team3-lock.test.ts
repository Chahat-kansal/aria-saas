import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 — only the business owner changes pay, approves leave, checks certificates and edits rosters (founder, 23 Dec 2026).
 * Every route below is called four ways: a till login of the business (a pos_users row, which getBid accepts), a staff login
 * with nothing switched on, a staff login with every permission, and the owner. The real getBid runs, not a stand-in.
 *
 * MUTATION CHECK (RUN-TEAM-3.md): treating a till login as the owner in resolveTeamActor turned every "till" line red.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: vi.fn(async () => null) }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueForWindow: async () => ({ revenue: 0, transaction_count: 0 }) }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: vi.fn(async () => ({ ok: true })) }))

import { reset, rowsOf, state } from './team3-fake-db'

const ID = '00000000-0000-4000-8000-00000000aaaa', MGR = '00000000-0000-4000-8000-00000000bbbb'
const ALL = ['approve_timesheets', 'approve_leave', 'edit_roster', 'see_pay_rates', 'run_pay']
type Mod = Record<string, (r: Request, c?: unknown) => Promise<Response>>
const load: Record<string, () => Promise<Mod>> = {
  'staff/members': () => import('@/app/api/staff/members/route') as unknown as Promise<Mod>,
  'staff/logins': () => import('@/app/api/staff/logins/route') as unknown as Promise<Mod>,
  'staff/[id]/access': () => import('@/app/api/staff/[id]/access/route') as unknown as Promise<Mod>,
  'staff/members/[id]': () => import('@/app/api/staff/members/[id]/route') as unknown as Promise<Mod>,
  'staff/members/[id]/pay-rates': () => import('@/app/api/staff/members/[id]/pay-rates/route') as unknown as Promise<Mod>,
  'staff/[id]': () => import('@/app/api/staff/[id]/route') as unknown as Promise<Mod>,
  'staff': () => import('@/app/api/staff/route') as unknown as Promise<Mod>,
  'staff/hr': () => import('@/app/api/staff/hr/route') as unknown as Promise<Mod>,
  'staff/pay-items': () => import('@/app/api/staff/pay-items/route') as unknown as Promise<Mod>,
  'staff/permissions': () => import('@/app/api/staff/permissions/route') as unknown as Promise<Mod>,
  'staff/invite': () => import('@/app/api/staff/invite/route') as unknown as Promise<Mod>,
  'staff/whos-in': () => import('@/app/api/staff/whos-in/route') as unknown as Promise<Mod>,
  'staff/whos-in/home': () => import('@/app/api/staff/whos-in/home/route') as unknown as Promise<Mod>,
  'staff/availability/[id]': () => import('@/app/api/staff/availability/[id]/route') as unknown as Promise<Mod>,
  'staff/requests': () => import('@/app/api/staff/requests/route') as unknown as Promise<Mod>,
  'staff/attention': () => import('@/app/api/staff/attention/route') as unknown as Promise<Mod>,
  'staff/workforce-insights': () => import('@/app/api/staff/workforce-insights/route') as unknown as Promise<Mod>,
  'staff/reports/attendance': () => import('@/app/api/staff/reports/attendance/route') as unknown as Promise<Mod>,
  'staff/payroll': () => import('@/app/api/staff/payroll/route') as unknown as Promise<Mod>,
  'staff/payroll/[id]': () => import('@/app/api/staff/payroll/[id]/route') as unknown as Promise<Mod>,
  'staff/payroll/[id]/export': () => import('@/app/api/staff/payroll/[id]/export/route') as unknown as Promise<Mod>,
  'staff/payroll/[id]/files': () => import('@/app/api/staff/payroll/[id]/files/route') as unknown as Promise<Mod>,
  'staff/payroll/[id]/lodge': () => import('@/app/api/staff/payroll/[id]/lodge/route') as unknown as Promise<Mod>,
  'staff/payroll/[id]/payslips': () => import('@/app/api/staff/payroll/[id]/payslips/route') as unknown as Promise<Mod>,
  'staff/payroll/run': () => import('@/app/api/staff/payroll/run/route') as unknown as Promise<Mod>,
  'staff/payroll/approve': () => import('@/app/api/staff/payroll/approve/route') as unknown as Promise<Mod>,
  'staff/payroll/aba': () => import('@/app/api/staff/payroll/aba/route') as unknown as Promise<Mod>,
  'staff/onboarding': () => import('@/app/api/staff/onboarding/route') as unknown as Promise<Mod>,
  'staff/onboarding/signed': () => import('@/app/api/staff/onboarding/signed/route') as unknown as Promise<Mod>,
  'staff/hiring': () => import('@/app/api/staff/hiring/route') as unknown as Promise<Mod>,
  'staff/hiring/file': () => import('@/app/api/staff/hiring/file/route') as unknown as Promise<Mod>,
  'staff/people': () => import('@/app/api/staff/people/route') as unknown as Promise<Mod>,
  'staff/reports/builder': () => import('@/app/api/staff/reports/builder/route') as unknown as Promise<Mod>,
  'staff/rules': () => import('@/app/api/staff/rules/route') as unknown as Promise<Mod>,
  'staff/cover/plan': () => import('@/app/api/staff/cover/plan/route') as unknown as Promise<Mod>,
  'staff/roster/outlook': () => import('@/app/api/staff/roster/outlook/route') as unknown as Promise<Mod>,
  'staff/roster/breaks': () => import('@/app/api/staff/roster/breaks/route') as unknown as Promise<Mod>,
  'staff/roster/typed': () => import('@/app/api/staff/roster/typed/route') as unknown as Promise<Mod>,
  'staff/handbook': () => import('@/app/api/staff/handbook/route') as unknown as Promise<Mod>,
  'staff/import': () => import('@/app/api/staff/import/route') as unknown as Promise<Mod>,
  'staff/people/record': () => import('@/app/api/staff/people/record/route') as unknown as Promise<Mod>,
  'training/draft-from-notes': () => import('@/app/api/training/draft-from-notes/route') as unknown as Promise<Mod>,
  'staff/skills': () => import('@/app/api/staff/skills/route') as unknown as Promise<Mod>,
  'staff/sites': () => import('@/app/api/staff/sites/route') as unknown as Promise<Mod>,
  'staff/early-pay': () => import('@/app/api/staff/early-pay/route') as unknown as Promise<Mod>,
  'staff/early-pay/[id]': () => import('@/app/api/staff/early-pay/[id]/route') as unknown as Promise<Mod>,
  'staff/leave': () => import('@/app/api/staff/leave/route') as unknown as Promise<Mod>,
  'staff/leave/[id]': () => import('@/app/api/staff/leave/[id]/route') as unknown as Promise<Mod>,
  'staff/leave/balances': () => import('@/app/api/staff/leave/balances/route') as unknown as Promise<Mod>,
  'staff/leave/calendar': () => import('@/app/api/staff/leave/calendar/route') as unknown as Promise<Mod>,
  'staff/documents': () => import('@/app/api/staff/documents/route') as unknown as Promise<Mod>,
  'staff/documents/file': () => import('@/app/api/staff/documents/file/route') as unknown as Promise<Mod>,
  'staff/roster': () => import('@/app/api/staff/roster/route') as unknown as Promise<Mod>,
  'staff/roster/publish': () => import('@/app/api/staff/roster/publish/route') as unknown as Promise<Mod>,
  'staff/roster/dayline': () => import('@/app/api/staff/roster/dayline/route') as unknown as Promise<Mod>,
  'staff/roster/check': () => import('@/app/api/staff/roster/check/route') as unknown as Promise<Mod>,
  'staff/roster/price': () => import('@/app/api/staff/roster/price/route') as unknown as Promise<Mod>,
  'staff/roster/price/ledger': () => import('@/app/api/staff/roster/price/ledger/route') as unknown as Promise<Mod>,
  'staff/roster/templates': () => import('@/app/api/staff/roster/templates/route') as unknown as Promise<Mod>,
  'staff/roster/ai-draft': () => import('@/app/api/staff/roster/ai-draft/route') as unknown as Promise<Mod>,
  'staff/cover': () => import('@/app/api/staff/cover/route') as unknown as Promise<Mod>,
  'staff/open-shifts': () => import('@/app/api/staff/open-shifts/route') as unknown as Promise<Mod>,
  'staff/swap/[id]': () => import('@/app/api/staff/swap/[id]/route') as unknown as Promise<Mod>,
  'staff/availability': () => import('@/app/api/staff/availability/route') as unknown as Promise<Mod>,
  'staff/timesheets': () => import('@/app/api/staff/timesheets/route') as unknown as Promise<Mod>,
  'staff/timesheets/[id]': () => import('@/app/api/staff/timesheets/[id]/route') as unknown as Promise<Mod>,
  'staff/timesheets/review': () => import('@/app/api/staff/timesheets/review/route') as unknown as Promise<Mod>,
  'staff/timesheets/report': () => import('@/app/api/staff/timesheets/report/route') as unknown as Promise<Mod>,
  'staff/timesheets/rules': () => import('@/app/api/staff/timesheets/rules/route') as unknown as Promise<Mod>,
  'pos/staff-leave': () => import('@/app/api/pos/staff-leave/route') as unknown as Promise<Mod>,
  'pos/staff-shifts': () => import('@/app/api/pos/staff-shifts/route') as unknown as Promise<Mod>,
  'pos/shift-reports/labour-this-week': () => import('@/app/api/pos/shift-reports/labour-this-week/route') as unknown as Promise<Mod>,
  'pos/timesheets/export': () => import('@/app/api/pos/timesheets/export/route') as unknown as Promise<Mod>,
}
const Q = `week_start=2026-12-14&business_id=b1&staff_member_id=${ID}&id=${ID}&from=2026-12-14&to=2026-12-20&start=2026-12-14&end=2026-12-20&kind=stp&run_id=${ID}&format=csv`
const BODY = { week_start: '2026-12-14', shifts: [], ids: [ID], run_id: ID, status: 'approved', action: 'approve', id: ID, staff_id: ID, staff_member_id: ID, leave_type: 'annual', days: 5, hourly_rate_dollars: 99, rate_type: 'default', pay_rate_cents: 9900, period_start: '2026-12-14', period_end: '2026-12-20', approved: true, on: true, permission: 'run_pay', name: 'x', first_name: 'A', last_name: 'B', position: 'C', auto_approve: true, tolerance_min: 5, document_type: 'rsa', document_name: 'RSA', is_verified: true, start_date: '2026-12-21', end_date: '2026-12-22' }
const call = async (route: string, method: string) => {
  const m = await load[route]()
  const r = await m[method](new Request(`http://t/x?${Q}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(route === 'staff/leave/[id]' ? { status: 'approved' } : BODY) }), { params: { id: ID } })
  return r.status
}
/** [route, method, the permission that lets a manager in; null = the owner only] */
const ROUTES: Array<[string, string, string | null]> = [
  ['staff/rules', 'GET', null], ['staff/rules', 'POST', null], ['staff/skills', 'POST', null], ['training/draft-from-notes', 'POST', null], ['staff/import', 'POST', null], ['staff/people/record', 'GET', null], ['staff/handbook', 'GET', null], ['staff/handbook', 'POST', null], ['staff/cover/plan', 'GET', null], ['staff/roster/outlook', 'GET', 'edit_roster'], ['staff/roster/breaks', 'POST', 'edit_roster'], ['staff/roster/typed', 'POST', 'edit_roster'],
  ['staff', 'GET', null], ['staff', 'POST', null], ['staff/[id]', 'GET', null], ['staff/[id]', 'PATCH', null], ['staff/[id]/access', 'POST', null], ['staff/logins', 'POST', null],
  ['staff/members', 'GET', null], ['staff/members', 'POST', null], ['staff/members/[id]', 'GET', null], ['staff/members/[id]', 'PATCH', null],
  ['staff/members/[id]/pay-rates', 'GET', 'see_pay_rates'], ['staff/members/[id]/pay-rates', 'POST', null],
  ['staff/hr', 'GET', null], ['staff/hr', 'PUT', null], ['staff/pay-items', 'GET', null], ['staff/pay-items', 'PUT', null], ['staff/permissions', 'GET', null], ['staff/permissions', 'PUT', null], ['staff/invite', 'POST', null],
  ['staff/whos-in', 'GET', 'edit_roster'], ['staff/requests', 'GET', 'approve_leave'], ['staff/whos-in/home', 'POST', null], ['staff/availability/[id]', 'PATCH', null],
  ['staff/attention', 'GET', null], ['staff/workforce-insights', 'GET', null], ['staff/workforce-insights', 'POST', null], ['staff/reports/attendance', 'GET', null],
  ['staff/payroll', 'GET', 'run_pay'], ['staff/payroll', 'POST', 'run_pay'], ['staff/payroll/[id]', 'GET', null], ['staff/payroll/[id]', 'PATCH', null], ['staff/payroll/[id]/export', 'GET', null],
  ['staff/payroll/[id]/files', 'GET', null], ['staff/payroll/[id]/lodge', 'POST', null], ['staff/payroll/[id]/payslips', 'GET', 'run_pay'], ['staff/payroll/run', 'GET', 'run_pay'], ['staff/payroll/approve', 'POST', 'run_pay'], ['staff/payroll/aba', 'GET', null],
  ['staff/onboarding', 'GET', null], ['staff/onboarding', 'PUT', null], ['staff/onboarding', 'POST', null], ['staff/onboarding/signed', 'GET', null],
  ['staff/hiring', 'GET', null], ['staff/hiring', 'PUT', null], ['staff/hiring', 'POST', null], ['staff/hiring/file', 'GET', null],
  ['staff/people', 'GET', null], ['staff/people', 'POST', null],
  ['staff/reports/builder', 'GET', null], ['staff/reports/builder', 'POST', null],
  ['staff/sites', 'GET', null], ['staff/sites', 'POST', null],
  ['staff/early-pay', 'GET', null], ['staff/early-pay', 'PUT', null], ['staff/early-pay/[id]', 'POST', null],
  ['staff/leave', 'GET', 'approve_leave'], ['staff/leave', 'POST', null], ['staff/leave', 'PATCH', null], ['staff/leave/[id]', 'PATCH', 'approve_leave'], ['staff/leave/balances', 'GET', null], ['staff/leave/balances', 'PUT', null], ['staff/leave/calendar', 'GET', 'approve_leave'], ['staff/leave/calendar', 'POST', null],
  ['staff/documents', 'POST', null], ['staff/documents', 'PATCH', null], ['staff/documents/file', 'GET', null],
  ['staff/roster/dayline', 'GET', 'edit_roster'], ['staff/roster/dayline', 'POST', 'edit_roster'], ['staff/roster', 'GET', 'edit_roster'], ['staff/roster', 'POST', 'edit_roster'], ['staff/roster/publish', 'POST', 'edit_roster'], ['staff/roster/check', 'POST', 'edit_roster'], ['staff/roster/check', 'PUT', null], ['staff/roster/price', 'POST', null], ['staff/roster/price/ledger', 'POST', null],
  ['staff/roster/templates', 'GET', null], ['staff/roster/templates', 'POST', null], ['staff/roster/templates', 'DELETE', null], ['staff/roster/ai-draft', 'POST', null], ['staff/cover', 'GET', null], ['staff/cover', 'POST', null], ['staff/open-shifts', 'POST', null], ['staff/open-shifts', 'DELETE', null], ['staff/swap/[id]', 'PATCH', null], ['staff/availability', 'GET', null], ['staff/availability', 'POST', null],
  ['staff/timesheets', 'GET', 'approve_timesheets'], ['staff/timesheets', 'POST', null], ['staff/timesheets', 'DELETE', null], ['staff/timesheets/[id]', 'PATCH', 'approve_timesheets'], ['staff/timesheets/[id]', 'DELETE', null], ['staff/timesheets/review', 'GET', 'approve_timesheets'], ['staff/timesheets/review', 'POST', 'approve_timesheets'], ['staff/timesheets/report', 'GET', null], ['staff/timesheets/rules', 'GET', 'approve_timesheets'], ['staff/timesheets/rules', 'PUT', null],
  ['pos/staff-leave', 'GET', null], ['pos/staff-shifts', 'GET', null], ['pos/shift-reports/labour-this-week', 'GET', null], ['pos/timesheets/export', 'GET', null],
]

beforeEach(() => {
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Sip', industry: 'cafe', business_state: 'VIC', created_at: '2026-01-01T00:00:00Z', businesses: { user_id: 'u-owner' } }],
    pos_users: [{ id: 'pu1', business_id: 'b1', user_id: null, auth_user_id: 'u-till', role: 'manager', is_active: true }],
    user_active_business: [{ user_id: 'u-till', business_id: 'b1' }],
    staff_members: [
      { id: ID, business_id: 'b1', user_id: 'u-sam', first_name: 'Sam', last_name: 'Ortiz', status: 'active', portal_enabled: true, employment_type: 'casual', pay_rate_cents: 3200, custom_fields: {}, updated_at: '2026-12-01T00:00:00Z', businesses: { user_id: 'u-owner' } },
      { id: MGR, business_id: 'b1', user_id: 'u-mia', first_name: 'Mia', last_name: 'Chen', status: 'active', portal_enabled: true, employment_type: 'casual', pay_rate_cents: 3500, custom_fields: { hr: { permissions: ALL } }, updated_at: '2026-12-01T00:00:00Z', businesses: { user_id: 'u-owner' } },
    ],
    staff_leave: [{ id: ID, business_id: 'b1', staff_id: ID, leave_type: 'annual', start_date: '2026-12-21', end_date: '2026-12-22', days_taken: 2, status: 'pending' }],
    staff_documents: [{ id: ID, business_id: 'b1', staff_id: 'someone-else', document_type: 'rsa', document_name: 'RSA' }],
    pos_timesheets: [{ id: ID, business_id: 'b1', staff_id: 'ps1', staff_member_id: ID, staff_name: 'Sam Ortiz', clock_in: '2026-12-14T22:00:00Z', clock_out: '2026-12-15T02:00:00Z', break_minutes: 0, hours_worked: 4, pay_rate_cents: 3200, total_pay_cents: 12800, approved: false, status: 'pending', allowances: [], updated_at: '2026-12-15T02:00:00Z' }],
    payroll_runs: [{ id: ID, business_id: 'b1', period_start: '2026-12-14', period_end: '2026-12-20', status: 'draft', line_items: [], approved_at: null, stp_lodged_at: null }],
  })
})
const REFUSED = [400, 401, 403, 404]
const untouched = () => JSON.stringify(['staff_leave', 'staff_documents', 'payroll_runs', 'pos_timesheets', 'staff_members', 'agent_settings', 'staff_pay_rates', 'pos_rosters', 'staff_shifts'].map(t => rowsOf(t)))

describe.each(ROUTES)('%s %s', (route, method, permission) => {
  it('refuses a till login of the business, and changes nothing', async () => {
    state.user = { id: 'u-till' }; const before = untouched()
    expect(REFUSED).toContain(await call(route, method))
    expect(untouched()).toBe(before)
  })
  it('refuses a staff login with nothing switched on, and changes nothing', async () => {
    state.user = { id: 'u-sam' }; const before = untouched()
    expect(REFUSED).toContain(await call(route, method))
    expect(untouched()).toBe(before)
  })
  it(permission ? `lets a manager in with "${permission}" and not without it` : 'refuses a manager even with every permission', async () => {
    state.user = { id: 'u-mia' }
    if (!permission) { const before = untouched(); expect(REFUSED).toContain(await call(route, method)); expect(untouched()).toBe(before); return }
    let status: number | string
    try { status = await call(route, method) } catch (e) { status = String(e) }   // past the gate: this stand-in cannot run every handler to the end
    expect([401, 403]).not.toContain(status)
    rowsOf('staff_members').find(m => m.id === MGR)!.custom_fields = { hr: { permissions: ALL.filter(p => p !== permission) } }
    expect(REFUSED).toContain(await call(route, method))
  })
  it('lets the owner in', async () => {
    state.user = { id: 'u-owner' }
    let status: number | string
    try { status = await call(route, method) } catch (e) { status = String(e) }
    expect([401, 403]).not.toContain(status)
  })
})

describe('what the till keeps', () => {
  const at = async (method: string, body?: unknown) => { const m = await import('@/app/api/pos/timesheets/route') as unknown as Mod; const r = await m[method](new Request('http://t/x?from=2026-12-01&to=2026-12-31', { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })); return { status: r.status, json: await r.json() as Record<string, unknown> } }
  it('sees who is on and for how long, without what they are paid', async () => {
    state.user = { id: 'u-till' }
    const r = await at('GET')
    expect(r.status).toBe(200)
    expect(r.json.sessions).toMatchObject([{ staff_name: 'Sam Ortiz', total_minutes: 240, pay_rate_cents: null }])
    state.user = { id: 'u-owner' }
    expect((await at('GET')).json.sessions).toMatchObject([{ pay_rate_cents: 3200 }])
  })
  it('clocks someone on and off, but cannot approve hours', async () => {
    state.user = { id: 'u-till' }
    const on = await at('POST', { staff_name: 'Mia Chen' })
    expect(on).toMatchObject({ status: 200, json: { session: { staff_name: 'Mia Chen', pay_rate_cents: null } } })
    const id = (on.json.session as { id: string }).id
    expect(rowsOf('pos_timesheets').find(t => t.id === id)!.pay_rate_cents).toBe(3500)          // still stored for the owner
    expect((await at('PATCH', { session_id: id })).status).toBe(200)
    expect((await at('PATCH', { session_id: ID, approve: true })).status).toBe(403)
    expect(rowsOf('pos_timesheets').every(t => t.approved !== true)).toBe(true)
  })
  it('the PIN clock is not behind the owner gate', async () => {
    state.user = { id: 'u-till' }
    for (const p of [() => import('@/app/api/staff/timesheets/clock-in/route'), () => import('@/app/api/staff/timesheets/clock-out/route')]) {
      const m = await p() as unknown as Mod
      const r = await m.POST(new Request('http://t/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }))
      expect(await r.json()).toEqual({ error: 'PIN required' })
    }
  })
  it('a person cannot open someone else’s certificate from a till login or their own', async () => {
    for (const u of ['u-till', 'u-sam']) { state.user = { id: u }; expect(await call('staff/documents/file', 'GET')).toBe(404) }
  })
})
