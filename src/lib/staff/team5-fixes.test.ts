import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * TEAM-5 batch 1 — the eight faults the audit found, each held by the route or the sum behind it.
 * MUTATION CHECKS are listed in docs/aria/RUN-TEAM-5.md; every one was run and went red.
 */
const sms = vi.fn(async (_to: string, _m: string) => ({ ok: true }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('./notices-store', () => ({ syncNotices: async () => ({}) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: (a: string, b: string) => sms(a, b) }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: async () => undefined }))

import { reset, rowsOf, state } from './team3-fake-db'
import { cell } from './hours-export'
import { matchLogins } from './logins'
import { combine } from './performance'
import { checkWeek } from './roster-check-load'
import { withPending } from './roster-pending'
import { clashesWithAvailability, finishDay } from './roster-shape'
import type { ShiftEntry } from './roster'
import { GET as rosterGet, POST as rosterPost, DELETE as rosterDrop } from '@/app/api/staff/roster/route'
import { POST as publish } from '@/app/api/staff/roster/publish/route'
import { GET as performance } from '@/app/api/staff/performance/route'
import { GET as download } from '@/app/api/pos/timesheets/export/route'
import { GET as messages, POST as send } from '@/app/api/staff/messages/route'

type J = Record<string, any>
const SAM = '22222222-2222-4222-8222-222222222222', MIA = '33333333-3333-4333-8333-333333333333', BEN = '44444444-4444-4444-8444-444444444444', W = '2027-02-01'
const p = (id: string, first: string, x: J = {}) => ({ id, business_id: 'b1', user_id: null, first_name: first, last_name: 'Lee', preferred_name: null, status: 'active', portal_enabled: false, position: 'Barista', employment_type: 'casual', pay_rate_cents: 3500, mobile: '0400000001', custom_fields: {}, updated_at: 'x', ...x })
const shift = (id: string, who: string, day: string, a: string, b: string, x: J = {}) => ({ id, staff_member_id: who, staff_name: who === SAM ? 'Sam Lee' : 'Mia Lee', staff_color: '#111111', start_time: `${day}T${a}:00`, end_time: `${finishDay(day, a, b)}T${b}:00`, break_minutes: 0, role: 'Barista', hours: 0, cost_cents: 0, outlet_id: null, area_id: null, area_name: null, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled', ...x }) as unknown as ShiftEntry
const call = async (f: unknown, url: string, body?: unknown, method = body ? 'POST' : 'GET') => { const r = await (f as (r: Request) => Promise<Response>)(new Request('http://t/x' + url, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })), text = await r.text(); let j: J = {}; try { j = JSON.parse(text) } catch { /* a file */ } return { status: r.status, text, j } }
const stored = () => rowsOf('pos_rosters').find(r => r.week_start === W)!
const sheet = (id: string, who: string, day: string, from: string, to: string, x: J = {}) => ({ id, business_id: 'b1', staff_member_id: who, staff_name: who === SAM ? 'Sam Lee' : 'Mia Lee', clock_in: `${day}T${from}:00+11:00`, clock_out: `${day}T${to}:00+11:00`, break_minutes: 0, break_type: 'unpaid', approved: true, status: 'approved', allowances: null, pay_rate_cents: 3500, hours_worked: null, ...x })

beforeEach(() => {
  sms.mockClear(); sms.mockImplementation(async () => ({ ok: true }))
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-30T00:00:00Z') })
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Test Cafe', industry: 'cafe', business_state: 'VIC', created_at: '2026-01-01T00:00:00Z' }],
    pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Main', is_default: true, is_active: true }],
    staff_members: [p(SAM, 'Sam'), p(MIA, 'Mia', { mobile: null }), p(BEN, 'Ben', { business_id: 'b2' })],
    pos_rosters: [{ id: '99999999-9999-4999-8999-999999999999', business_id: 'b1', outlet_id: 'o1', week_start: W, status: 'published', published: true, published_at: 'x', updated_at: '2027-01-29T00:00:00Z', shifts: [shift('s1', SAM, '2027-02-03', '09:00', '15:00'), shift('s2', MIA, '2027-02-04', '09:00', '15:00')] }],
    pos_timesheets: [], staff_messages: [], pos_sales: [], staff_leave: [], staff_shifts: [],
  })
})

describe('1. a message goes to nobody unless somebody is picked', () => {
  const none = () => { expect(sms).not.toHaveBeenCalled(); expect(rowsOf('staff_messages')).toHaveLength(0) }
  it('no person and no "everyone" is refused, and nothing is sent', async () => { const r = await call(send, '', { body: 'Hi' }); expect(r.status).toBe(400); expect(r.j.error).toContain('Nothing was sent'); none() })
  it('one person and everyone together is refused', async () => { expect((await call(send, '', { body: 'Hi', recipient_id: SAM, is_broadcast: true })).status).toBe(400); none() })
  it('"true" as a word is not a yes', async () => { expect((await call(send, '', { body: 'Hi', is_broadcast: 'true' })).status).toBe(400); none() })
  it('everyone in the app texts nobody', async () => { const r = await call(send, '', { body: 'Hi', is_broadcast: true }); expect(r.j).toMatchObject({ people: 2, texted: 0 }); expect(sms).not.toHaveBeenCalled(); expect(rowsOf('staff_messages')).toHaveLength(1) })
  it('a text to everyone needs the number the owner was shown', async () => {
    const wrong = await call(send, '', { body: 'Hi', is_broadcast: true, by_sms: true, sms_count: 9 }); expect(wrong.status).toBe(409); none()
    expect((await call(send, '', { body: 'Hi', is_broadcast: true, by_sms: true })).status).toBe(409); none()
    const ok = await call(send, '', { body: 'Hi', is_broadcast: true, by_sms: true, sms_count: 1 }); expect(ok.j).toMatchObject({ people: 2, texted: 1, no_mobile: 1 }); expect(sms).toHaveBeenCalledTimes(1)
  })
  it('a text that failed is not counted as sent', async () => { sms.mockImplementation(async () => ({ ok: false })); expect((await call(send, '', { body: 'Hi', is_broadcast: true, by_sms: true, sms_count: 1 })).j).toMatchObject({ texted: 0, text_failed: 1 }) })
  it('not to another business’s person, and not from a staff login', async () => { expect((await call(send, '', { body: 'Hi', recipient_id: BEN })).status).toBe(404); none(); rowsOf('staff_members')[0].user_id = 'u-sam'; rowsOf('staff_members')[0].portal_enabled = true; state.user = { id: 'u-sam' }; expect((await call(send, '', { body: 'Hi', is_broadcast: true })).status).toBe(403); none() })
  it('the page is told how many, as numbers only', async () => { const r = await call(messages, ''); expect(r.j.reach).toEqual({ people: 2, with_mobile: 1 }); expect(r.text).not.toContain('0400') })
})

describe('2 and 7. saving never hides, or quietly changes, a published week', () => {
  const mine = () => [shift('s1', SAM, '2027-02-03', '10:00', '16:00'), shift('s2', MIA, '2027-02-04', '09:00', '15:00')]
  const save = (shifts: unknown[], x: J = {}) => call(rosterPost, '', { week_start: W, status: 'draft', shifts, ...x })
  it('staff keep the week as it was; the owner gets their own changes back', async () => {
    const was = JSON.stringify(stored()), r = await save(mine()); expect(r.j.waiting).toBe(true); expect(JSON.stringify(stored())).toBe(was)
    const owner = await call(rosterGet, '?week_start=' + W); expect(owner.j).toMatchObject({ published: true }); expect(owner.j.waiting).toBeTruthy(); expect(owner.j.shifts[0].start_time).toBe('2027-02-03T10:00:00')
    const wall = await call(rosterGet, `?week_start=${W}&view=published`); expect(wall.j.waiting).toBeNull(); expect(wall.j.shifts[0].start_time).toBe('2027-02-03T09:00:00')
  })
  it('publish shows them and nothing is left waiting', async () => {
    await save(mine()); expect((await call(publish, '', { week_start: W, shifts: mine() })).status).toBe(200)
    expect((stored().shifts as J[])[0].start_time).toBe('2027-02-03T10:00:00'); expect((await call(rosterGet, '?week_start=' + W)).j.waiting).toBeNull()
  })
  it('dropping them goes back to what staff see', async () => { await save(mine()); expect((await call(rosterDrop, '?week_start=' + W, undefined, 'DELETE')).status).toBe(200); const g = await call(rosterGet, '?week_start=' + W); expect(g.j.waiting).toBeNull(); expect(g.j.shifts[0].start_time).toBe('2027-02-03T09:00:00') })
  it('dropping them takes off the open shifts Aria put up with them, and leaves the ones staff can already see', async () => {
    const out = '2027-01-20T00:00:00Z'; Object.assign(stored(), { published_at: out })
    const open = (id: string, made: string, x: J = {}) => ({ id, business_id: stored().business_id, outlet_id: stored().outlet_id ?? null, staff_member_id: null, status: 'open', start_time: '2027-02-03T16:00:00', end_time: '2027-02-03T20:00:00', break_minutes: 0, ai_generated: true, created_at: made, ...x })
    rowsOf('staff_shifts').push(open('seen', '2027-01-19T00:00:00Z'), open('waits', '2027-01-21T00:00:00Z'), open('owner', '2027-01-21T00:00:00Z', { ai_generated: false }))
    await save(mine()); expect((await call(rosterDrop, '?week_start=' + W, undefined, 'DELETE')).status).toBe(200)
    expect(rowsOf('staff_shifts').filter(r => r.status === 'open').map(r => r.id).sort()).toEqual(['owner', 'seen'])
  })
  it('published and not touched: no notice warnings and nobody to tell again, also for a week published before this was fixed; one minute moved: one warning, one person', async () => {
    rowsOf('businesses')[0].industry = 'retail'
    const was = stored().shifts as ShiftEntry[], warned = async (l = stored().shifts as unknown[]) => (await checkWeek('b1', W, l, 'o1')).breaches.filter(b => b.kind === 'short_notice')
    const first = await call(publish, '', { week_start: W, shifts: was }); expect(first.status).toBe(200); expect(await warned()).toEqual([])
    const again = async (shifts: unknown[]) => { const r = await call(publish, '', { week_start: W, shifts }); expect(r.status).toBe(200); return r.j }
    expect(await again(stored().shifts as unknown[])).toMatchObject({ notified: 0, unchanged: 2 })
    // What real shops have stored: the times with their seconds.
    const old = (stored().shifts as ShiftEntry[]).map(s => ({ ...s, told: `${s.start_time}|${s.end_time}` })); expect(old[0].told).toBe('2027-02-03T09:00:00|2027-02-03T15:00:00')
    stored().shifts = old; expect(await warned()).toEqual([]); expect(await again(old)).toMatchObject({ notified: 0, unchanged: 2 })
    stored().shifts = old; const moved = old.map((s, i) => (i ? s : { ...s, end_time: '2027-02-03T15:01:00' })); expect((await warned(moved)).map(b => b.shift_id)).toEqual(['s1'])
    expect(await again(moved)).toMatchObject({ unchanged: 1 })
  })
  it('taking a week back from staff is its own choice', async () => { await save(mine(), { hide: true }); expect(stored()).toMatchObject({ published: false, status: 'draft' }) })
  it('a week that could not be read is never drawn as an empty one, or drafted over', () => { const s = readFileSync('src/app/dashboard/staff/roster/page.tsx', 'utf8'); expect(s).not.toContain('keep empty state'); expect(s).toMatch(/catch \{[^}]*?\n?[^}]*setShifts\(\[\]\)[\s\S]{0,200}setLoadFailed\(true\)/); expect(s).toContain('if (loadFailed) { showToast('); expect(s).toContain('{!loadFailed && !lineFailed && <div'); expect(s).toContain('{!loading && !loadFailed && <WageSummary') })
  it('a week never published saves as before', async () => { Object.assign(stored(), { published: false, status: 'draft' }); expect((await save(mine())).j.waiting).toBe(false); expect((stored().shifts as J[])[0].start_time).toBe('2027-02-03T10:00:00') })
  it('a swap made while changes wait is kept; only what the owner touched is theirs', () => {
    const base = [shift('a', SAM, W, '09:00', '12:00'), shift('b', MIA, W, '09:00', '12:00'), shift('c', SAM, W, '13:00', '15:00')]
    const now = [base[0], { ...base[1], staff_member_id: SAM }, shift('n', MIA, W, '16:00', '18:00')], own = [shift('a', SAM, W, '10:00', '12:00'), base[1], base[2], shift('new', MIA, W, '07:00', '08:00')]
    const out = withPending(now, { base, shifts: own }); expect(out.map(s => s.id)).toEqual(['a', 'b', 'new', 'n']); expect(out[0].start_time).toContain('10:00'); expect(out[1].staff_member_id).toBe(SAM)
  })
  it('a shift the owner took off stays off', () => { const base = [shift('a', SAM, W, '09:00', '12:00')]; expect(withPending(base, { base, shifts: [] })).toEqual([]) })
  it('the manager’s Save asks for a draft, never a publish', () => { const s = readFileSync('src/app/staff/manage/page.tsx', 'utf8'); expect(s).toContain("status: 'draft', replace: true"); expect(s).not.toContain("published ? 'published' : 'draft'") })
})

describe('3. a shift past midnight', () => {
  it('finishes the next day, saves, and comes back whole', async () => {
    expect([finishDay('2027-02-28', '18:00', '01:00'), finishDay('2027-02-03', '09:00', '15:00')]).toEqual(['2027-03-01', '2027-02-03'])
    Object.assign(stored(), { published: false, status: 'draft' })
    // TEAM-7: this save takes the week's other shifts off, so it says what it loaded (`base`), as the page now does; without it the save is refused (roster-save-guard.test.ts).
    const r = await call(rosterPost, '', { week_start: W, status: 'draft', base: stored().shifts, shifts: [shift('n', SAM, '2027-02-05', '18:00', '01:00')] }); expect(r.status).toBe(200); expect(r.j.shifts[0]).toMatchObject({ end_time: '2027-02-06T01:00:00', hours: 7 })
  })
  it('meets a time they can’t work in the evening', () => { expect(clashesWithAvailability({ staff_member_id: SAM, day_of_week: 5, unavailable_from: '20:00:00', unavailable_until: '22:00:00' }, '2027-02-05T18:00:00', '2027-02-06T01:00:00')).toBe(true) })
  // The shift form is the shift line now (TEAM-6); its finish past midnight is tested in shift-line.test.ts.
  it('templates use it', () => { expect(readFileSync('src/app/dashboard/staff/roster/page.tsx', 'utf8')).toContain('finishDay(targetDate') })
})

it('4. the pay run’s own page is linked from the list of runs', () => { expect(readFileSync('src/app/dashboard/staff/payroll/page.tsx', 'utf8')).toContain('href={`/dashboard/staff/payroll/${run.id}`}') })

describe('5. the downloads', () => {
  const Q = '?start_date=2027-01-18&end_date=2027-01-24'
  beforeEach(() => { rowsOf('pos_timesheets').push(sheet('w', SAM, '2027-01-20', '09:00', '13:00'), sheet('sun', SAM, '2027-01-24', '09:00', '13:00')) })
  it('Sunday is paid as Sunday, and the file adds up to the page', async () => {
    const { loadCheckedDays } = await import('./timesheet-check-load'), page = (await loadCheckedDays('b1', '2027-01-18', '2027-01-24')).sheets
    let sum = 0; for (const s of page) sum += s.pay_cents!
    expect(page[1].pay_cents!).toBeGreaterThan(page[0].pay_cents!)
    const csv = (await call(download, Q + '&format=csv')).text; expect(csv).toContain((sum / 100).toFixed(2)); expect(csv).toContain('award rates'); expect(csv).not.toContain((8 * 35).toFixed(2))
    const lines = (await call(download, Q + '&format=csv&detail=1')).text; for (const s of page) expect(lines).toContain((s.pay_cents! / 100).toFixed(2))
  })
  it('no rate on file says so, never 0.00, and is named and left out of the total', async () => {
    rowsOf('staff_members')[1].pay_rate_cents = null; rowsOf('pos_timesheets').push(sheet('m', MIA, '2027-01-21', '09:00', '13:00', { pay_rate_cents: null }))
    const csv = (await call(download, Q + '&format=csv')).text, mia = csv.split('\n').find(l => l.startsWith('Mia'))!; expect(mia).toContain('no rate'); expect(mia).not.toContain('0.00,'); expect(csv).toContain('No pay rate on file for some shifts: '); expect(csv).toContain('without 1 with no rate')
  })
  it('hours still waiting for approval are counted, not paid', async () => { rowsOf('pos_timesheets').push(sheet('x', SAM, '2027-01-22', '09:00', '13:00', { approved: false, status: 'pending' })); const csv = (await call(download, Q + '&format=csv')).text; expect(csv).toContain('1 finished timesheet is still waiting'); expect(csv.split('\n').find(l => l.startsWith('Sam'))).toContain(',8.00,') })
  it('someone who has left is still in the file', async () => { rowsOf('staff_members')[0].status = 'terminated'; expect((await call(download, Q + '&format=csv')).text).toContain('Sam Lee') })
  it('a name cannot be a formula', () => { expect([cell('=1+1'), cell('a,b'), cell('-3.50')]).toEqual(["'=1+1", '"a,b"', '-3.50']) })
})

it('6. the pages that said the wrong thing open the right one', () => {
  for (const [f, to] of [['src/app/pos/timesheets/roster/page.tsx', "redirect('/dashboard/staff/roster')"], ['src/app/staff-portal/page.tsx', "redirect('/staff/portal')"], ['src/app/staff/portal/loyalty/page.tsx', "redirect('/staff/portal')"], /* TEAM-8: this older address is a staff member's; it sent them to the owner's print page, which refuses them. It opens their own slips. */ ['src/app/staff/payslip/[run_id]/page.tsx', '/staff/payslips?run=']]) expect(readFileSync(f, 'utf8'), f).toContain(to)
})

describe('8. sales an hour', () => {
  it('uses the same days for both', async () => {
    rowsOf('pos_timesheets').push(sheet('a', SAM, '2027-01-28', '09:00', '14:00'), sheet('b', SAM, '2027-01-08', '09:00', '14:00'))
    rowsOf('pos_sales').push(...['2027-01-28', '2027-01-08'].map((d, i) => ({ id: 's' + i, business_id: 'b1', status: 'completed', served_by: 'sam lee', total_amount: 500, created_at: `${d}T10:00:00+11:00` })))
    expect((await call(performance, '?days=30')).j.people).toMatchObject([{ name: 'Sam Lee', hours: 10, sales_cents: 100000, per_hour_cents: 10000 }])
    expect((await call(performance, '?days=7')).j.people).toMatchObject([{ hours: 5, sales_cents: 50000, per_hour_cents: 10000 }])
  })
  it('no hours is no figure; a sale with no name is counted apart', () => { expect(combine([{ served_by: 'Al', total_amount: 9 }, { served_by: null, total_amount: 5 }], [])).toMatchObject({ unnamed: 1, people: [{ per_hour_cents: null }] }) })
})

describe('one list of logins', () => {
  const who = { id: 'p1', first_name: 'Sam', last_name: 'Lee', user_id: 'u1', portal_enabled: true, invite_sent_at: null, pos_staff_id: null }, till = { id: 't', name: 'sam  LEE', role: 'cashier', is_active: true, last_login_at: null, staff_member_id: null, user_id: null }
  it('a link wins, a name is a guess and says so, and a stray is listed apart', () => {
    expect(matchLogins([who], [till], [{ id: 'k', name: 'Zed', role: 'staff', is_active: false }])).toMatchObject([{ staff_id: 'p1', staff_app: 'on', till: [{ by_name: true }] }, { staff_id: null, name: 'Zed', stock: [{ on: false }] }])
    expect(matchLogins([who], [{ ...till, name: 'Other', staff_member_id: 'p1' }], [])[0].till[0].by_name).toBe(false)
  })
  it('two people with one name are not guessed between', () => { const r = matchLogins([who, { ...who, id: 'p2' }], [till], []); expect(r).toHaveLength(3); expect(r[2].staff_id).toBeNull() })
})
