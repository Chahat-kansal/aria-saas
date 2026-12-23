import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * TEAM-3 item 9 — staff reports. Every figure comes from a record; what is not on record says so, in every total.
 * MUTATION CHECK (RUN-TEAM-3.md): counting a missing wage as 0 in report-data.ts turned tests red.
 */
const sent = vi.hoisted(() => ({ calls: [] as Array<Record<string, any>> }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => ({ ...fakeDb, auth: { getUser: async () => ({ data: { user: { id: 'u-owner', email: 'owner@example.com' } } }) } }) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: vi.fn(async (x: Record<string, unknown>) => { sent.calls.push(x); return { ok: true } }) }))

import { reset, rowsOf } from './team3-fake-db'
import { checkDef, periodDates, READY, runReport, toCsv, cellWords, type ReportDef } from './report-builder'
import { spread } from './report-data'
import { buildReport, reportEmail, sendStaffReport, type Built } from './report-store'
import { GET, POST } from '@/app/api/staff/reports/builder/route'

const SAM = '22222222-2222-4222-8222-222222222222', MIA = '33333333-3333-4333-8333-333333333333'
type J = Record<string, any>
const post = async (b: J) => { const r = await POST(new Request('http://t', { method: 'POST', body: JSON.stringify(b) })); return { status: r.status, text: await r.text() } }
const view = async () => await (await GET(new Request('http://t'))).json() as J
const def = (id: string, x: Partial<ReportDef> = {}): ReportDef => ({ ...READY.find(r => r.id === id)!.def, ...x })
const week = { period: { kind: 'last_week' as const } }
const build = async (d: ReportDef) => { const b = await buildReport('b1', d); if ('error' in b) throw new Error(b.error); return b }
const table = (b: Built) => b.result.rows.map(r => Object.fromEntries(r.map((c, i) => [b.result.columns[i].id, c.v])))

// Mon 14 to Sun 20 Dec 2026 is "last week" from Thu 24 Dec. Melbourne is UTC+11.
const shift = (id: string, who: string, name: string, day: string, a: string, b: string) => ({ id, staff_member_id: who, staff_name: name, start_time: `${day}T${a}`, end_time: `${day}T${b}`, break_minutes: 0, hours: 0, cost_cents: 0 })
const sheet = (id: string, who: string, name: string, from: string, to: string | null, rate: number | null) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: name, clock_in: from, clock_out: to, break_minutes: 0, break_type: null, hours_worked: null, pay_rate_cents: rate, approved: true, allowances: [], outlet_id: id === 't1' ? 'o1' : null })
beforeEach(() => {
  sent.calls = []; vi.useFakeTimers({ now: new Date('2026-12-24T01:00:00Z'), toFake: ['Date'] })
  const p = { business_id: 'b1', status: 'active', end_date: null, position: 'Barista', employment_type: 'casual', custom_fields: {}, updated_at: 'x' }
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip', industry: 'cafe' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Fitzroy', is_active: true }], staff_documents: [], training_certificates: [],
    staff_members: [{ ...p, id: SAM, first_name: 'Sam', last_name: 'Ortiz', pay_rate_cents: 3500, start_date: '2026-11-20' }, { ...p, id: MIA, first_name: 'Mia', last_name: 'Chen', pay_rate_cents: null, start_date: null }, { ...p, id: 'gone', first_name: 'Al', last_name: 'Fox', status: 'terminated', start_date: '2025-01-01', end_date: '2026-12-16' }],
    pos_rosters: [{ business_id: 'b1', week_start: '2026-12-14', published: true, status: 'published', shifts: [shift('r1', SAM, 'Sam Ortiz', '2026-12-14', '07:00', '11:00'), shift('r2', SAM, 'Sam Ortiz', '2026-12-15', '07:00', '11:00'), shift('r3', MIA, 'Mia Chen', '2026-12-14', '09:00', '12:00')] }],
    pos_timesheets: [sheet('t1', SAM, 'Sam Ortiz', '2026-12-13T20:20:00Z', '2026-12-14T00:00:00Z', 3500), sheet('t2', MIA, 'Mia Chen', '2026-12-13T22:00:00Z', '2026-12-14T01:00:00Z', null)],
    pos_sales: [{ id: 'a', business_id: 'b1', status: 'completed', total_amount: 200, created_at: '2026-12-13T21:30:00Z' }, { id: 'b', business_id: 'b1', status: 'draft', total_amount: 999, created_at: '2026-12-13T21:30:00Z' }],
  })
})

describe('the engine', () => {
  const d: ReportDef = { dataset: 'weeks', fields: ['worked_hours', 'wages', 'rostered_hours', 'difference'], filters: [], group_by: 'person', sort: null, period: { kind: 'last_week' } }
  const rows = [{ person: 'A', worked_hours: 10, rostered_hours: 8, wages: 1000 }, { person: 'A', worked_hours: 5, rostered_hours: 6, wages: null }, { person: 'B', worked_hours: 1, rostered_hours: null, wages: null }]
  it('adds what is known, says what is not, and never works a share out of a gap', () => {
    const r = runReport(d, rows)
    expect(r.rows.map(x => x.map((c, i) => cellWords(c, r.columns[i])))).toEqual([['A', '15', '$10.00 (1 not on record)', '14', '1'], ['B', '1', 'not on record', 'not on record', 'not on record']])
    expect(r.totals![2]).toEqual({ v: 1000, unknown: 2 })
    expect(runReport({ ...d, dataset: 'hours', fields: ['wage_pct'], group_by: null }, [{ sales: 0, wages: 500 }]).rows[0][0].v).toBeNull()
  })
  it('filters in dollars, and an unknown is not "less than" anything', () => {
    const f = (op: 'more' | 'less' | 'unknown', value: string) => runReport({ ...d, group_by: null, fields: ['person'], filters: [{ field: 'wages', op, value }] }, rows).count
    expect([f('more', '9'), f('less', '11'), f('unknown', ''), f('more', '')]).toEqual([1, 1, 2, 3])
  })
  it('refuses columns that are not there and dates that make no sense', () => {
    expect(checkDef({ ...d, fields: ['tax_file_number'] })).toBeTruthy(); expect(checkDef({ ...d, group_by: 'wages' })).toBeTruthy(); for (const r of READY) expect(checkDef(r.def)).toBeNull()
    expect(periodDates({ kind: 'last_week' }, '2026-12-24')).toEqual({ from: '2026-12-14', to: '2026-12-20' }); expect(periodDates({ kind: 'last_month' }, '2027-01-03')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(periodDates({ kind: 'custom', from: '2026-01-01', to: '2026-12-01' }, '2026-12-24')).toMatch(/92 days/)
  })
  it('a name that looks like a formula cannot run in a spreadsheet', () => { expect(toCsv(runReport({ ...d, group_by: null, fields: ['person', 'wages'] }, [{ person: '=HYPERLINK("x")', wages: -500 }]))).toBe('Person,Wages ($)\n"\'=HYPERLINK(""x"")",-5.00') })
  it('shares a shift over the hours it covered, past midnight too', () => {
    expect(spread('2026-12-14', '07:30', '09:00', 1.5, 3000)).toEqual([{ key: '2026-12-14T07', hours: 0.5, cents: 1000 }, { key: '2026-12-14T08', hours: 1, cents: 2000 }])
    expect(spread('2026-12-14', '23:00', '01:00', 2, null).map(x => x.key)).toEqual(['2026-12-14T23', '2026-12-15T00'])
  })
})

describe('the ready reports, from records', () => {
  it('attendance: late, worked, no clock-in', async () => {
    const b = await build(def('attendance', week))
    expect(table(b)).toMatchObject([{ person: 'Mia Chen', rostered: 1, worked: 1, no_clock: 0, late: 0 }, { person: 'Sam Ortiz', rostered: 2, worked: 1, no_clock: 1, late: 1, worked_pct: 50 }])
  })
  it('attendance says it does not know when nobody clocks on', async () => { rowsOf('pos_timesheets').length = 0; const b = await build(def('attendance', week)); expect(table(b)[0]).toMatchObject({ worked: null, no_clock: null, worked_pct: null }); expect(b.notes.join()).toMatch(/cannot say who worked/) })
  it('wages against sales by hour: completed sales only, and a missing pay rate leaves the share unknown', async () => {
    const t = table(await build(def('labour-hour', week)))
    expect(t.find(r => r.hour === '08:00')).toMatchObject({ sales: 20000 }); expect(t.find(r => r.hour === '08:00')!.wage_pct).toBeGreaterThan(0)
    expect(t.find(r => r.hour === '09:00')).toMatchObject({ wages: null, wage_pct: null })
  })
  it('roster against worked, and weeks past 38', async () => {
    const b = await build(def('actual', week)); expect(table(b)).toMatchObject([{ person: 'Mia Chen', rostered_hours: 3, worked_hours: 3, difference: 0, wages: null }, { person: 'Sam Ortiz', rostered_hours: 8, worked_hours: 3.67, difference: -4.33 }]); expect(b.notes.join()).toMatch(/not zero/)
    expect((await build(def('overtime', week))).result.rows).toHaveLength(0)
    for (let i = 0; i < 5; i++) rowsOf('pos_timesheets').push(sheet('x' + i, SAM, 'Sam Ortiz', `2026-12-${15 + i}T20:00:00Z`, `2026-12-${16 + i}T04:00:00Z`, 3500))
    expect(table(await build(def('overtime', week)))[0]).toMatchObject({ person: 'Sam Ortiz', worked_hours: 35.67 + 8, over_38: 5.67 })
  })
  it('who joined and left, with turnover in words', async () => {
    const b = await build(def('turnover')); expect(table(b)[0]).toMatchObject({ person: 'Al Fox', end: '2026-12-16' }); expect(table(b).find(r => r.person === 'Mia Chen')).toMatchObject({ months: null })
    expect(b.notes.join(' ')).toMatch(/1 left out of an average of 2 on the team: 50% turnover/)
  })
  it('certificates and leave run with nothing on file, and say so', async () => { expect((await build(def('papers'))).notes.join()).toMatch(/Nothing on file for Mia Chen, Sam Ortiz/); expect((await build(def('leave'))).notes.join()).toMatch(/2 casual people are left out/) })
  it('names the site of a shift, or says it is not on record', async () => { expect(table(await build({ dataset: 'shifts', fields: ['person', 'outlet'], filters: [], group_by: null, sort: { field: 'person', desc: false }, period: week.period }))).toEqual([{ person: 'Mia Chen', outlet: 'Fitzroy' }, { person: 'Sam Ortiz', outlet: 'Fitzroy' }])   // one site: it can only be there
    rowsOf('pos_outlets').push({ id: 'o2', business_id: 'b1', name: 'Carlton', is_active: true })                          // two sites: nothing says where Mia was
    expect(table(await build({ dataset: 'shifts', fields: ['person', 'outlet', 'outlet_how'], filters: [], group_by: null, sort: { field: 'person', desc: false }, period: week.period }))).toEqual([{ person: 'Mia Chen', outlet: null, outlet_how: null }, { person: 'Sam Ortiz', outlet: 'Fitzroy', outlet_how: 'The clock' }]) })
})

describe('saving, files and email', () => {
  it('keeps a report, records a download, and emails only the owner', async () => {
    const id = JSON.parse((await post({ action: 'save', name: 'My hours', def: def('actual', week) })).text).id as string
    expect((await view()).saved).toMatchObject([{ id, name: 'My hours' }])
    expect((await post({ action: 'file', name: 'My hours', def: def('actual', week) })).text).toMatch(/^\ufeff?Person,Rostered hours/); expect(sent.calls[0]).toMatchObject({ kind: 'staff', rowCount: 2 })
    expect((await post({ action: 'schedule', id, frequency: 'weekly', day: 1, to: 'someone@else.com' })).status).toBe(200)
    expect(rowsOf('aria_scheduled_reports')).toMatchObject([{ report_type: 'staff_report', recipients: ['owner@example.com'], send_at_hour: 18, send_on_days: [1], deliverable_spec: { report_id: id }, is_active: true }])
    await post({ action: 'schedule', id, frequency: 'monthly', day: 3 }); expect(rowsOf('aria_scheduled_reports')).toHaveLength(1)
    await post({ action: 'drop', id }); expect(rowsOf('aria_scheduled_reports')).toMatchObject([{ is_active: false }]); expect((await view()).saved).toEqual([])
  })
  it('will not email fixed dates, change a ready report, or save one that cannot run', async () => {
    const custom = def('actual', { period: { kind: 'custom', from: '2026-12-01', to: '2026-12-10' } }), id = JSON.parse((await post({ action: 'save', name: 'Fixed', def: custom })).text).id
    expect((await post({ action: 'schedule', id, frequency: 'weekly', day: 1 })).status).toBe(400); expect((await post({ action: 'save', id: 'actual', name: 'Mine', def: custom })).status).toBe(400)
    expect((await post({ action: 'save', name: 'Bad', def: { ...custom, period: { kind: 'custom' } } })).status).toBe(400)
  })
  it('writes the email from the same figures, with names made safe, and sends nothing without a key', async () => {
    rowsOf('staff_members')[0].last_name = '<b>x</b>'
    const m = reportEmail('Hours', await build(def('actual', week))); expect(m.html).not.toContain('<b>x</b>'); expect(m.html).toContain('not on record'); expect(m.subject).toBe('Hours, 14/12/2026 to 20/12/2026')
    delete process.env.RESEND_API_KEY; expect(await sendStaffReport('b1', { report_id: 'actual' }, ['owner@example.com'])).toBe(false)
    await expect(sendStaffReport('b1', { report_id: 'nope' }, [])).rejects.toThrow(/no longer exists/)
  })
  it('the general sender leaves a staff report alone', async () => { const s = (await import('node:fs')).readFileSync('src/lib/reports/send-scheduled-reports.ts', 'utf8'); expect(s.indexOf('=== STAFF_REPORT) continue')).toBeGreaterThan(0) })
})
