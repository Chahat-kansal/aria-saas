import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

/**
 * TEAM-8 — Leave, My hours and Pay slips in the person's language, from the sentences the server really writes; five weeks of hours; and the
 * manager's notice when somebody asks to cancel approved leave, through the stored notices.
 *
 * MUTATION CHECKS (each run, each went red; list in reports/team8/leave.md): W1 the server's dates back to "Mon, 1 Feb" · W2 the page asks for four weeks ·
 * W3 no notice for a cancel · W4 only leave answered lately is looked at · W5 the notice comes back for an old ask · W6 a sentence missing from the words.
 */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
const { sms, out } = vi.hoisted(() => ({ sms: vi.fn(), out: vi.fn() }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: sms }))
vi.mock('./staff-push', () => ({ pushReady: () => false, pushToOwner: async () => 0, pushToStaff: async () => 0 }))

import { countLeave, type LeaveFacts } from './leave-count'
import { withCancelAsk } from './leave-notes'
import { hoursChanges } from './hours-changes'
import { OWNER_THREAD, staffDrafts, type Facts } from './notices'
import { syncNotices } from './notices-store'
import { known, LANGS, say } from './portal-words'
import { reset, rowsOf, state } from './team3-fake-db'
import { historyLines } from './timesheet-check-load'
import { GET as mine } from '@/app/api/staff/portal/timesheets/route'
import { PATCH as cancel } from '@/app/api/staff/portal/leave/route'

const OTHERS = LANGS.map(l => l.code).filter(l => l !== 'en'), TZ = 'Australia/Melbourne', uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, KIT = uid(1), LEAVE = uid(60)
/** No English left: only names, and words that are the same everywhere. */
function translated(text: string, own: string[] = []) {
  for (const l of OTHERS) { const t = known(l, text), left = [...own, 'Aria', 'casual'].reduce((s, o) => s.split(o).join(''), t); if (l === 'vi') expect(left, `${l}: ${text}`).not.toMatch(/\b(the|your|you|leave|hours|changed|why|on|is|was|Mon|Tue|Wed|Feb)\b/i); else expect(left, `${l}: ${text}`).not.toMatch(/[A-Za-z]{2}/) }
}
const facts = (x: Partial<LeaveFacts> = {}): LeaveFacts => ({ person: { employment_type: 'full_time', week_hours: null, day_hours: null }, roster: [], pattern: null, usual: null, holiday: () => false, ...x })
const day = (n: number) => `2027-02-${String(n).padStart(2, '0')}`

describe('what the server says, in the language of the phone', () => {
  it('how leave was counted: roster, no roster, holidays, far ahead, nothing to take', () => {
    const roster = [1, 2, 3, 4, 5, 6].map(n => ({ start_time: `${day(n)}T09:00:00`, end_time: `${day(n)}T17:06:00`, break_minutes: 30 }))
    for (const f of [facts({ roster }), facts(), facts({ roster, holiday: d => d === day(3) }), facts({ roster, holiday: d => d === day(2) || d === day(3) }), facts({ roster, holiday: () => null }), facts({ holiday: () => true }), facts({ person: { employment_type: 'casual', week_hours: null, day_hours: null } })]) { const c = countLeave(f, day(1), day(7)); expect(c.words.length).toBeGreaterThan(0); c.words.forEach(w => translated(w)) }
  })
  it('refusals, with their dates and kinds', () => {
    for (const s of ['You have already asked for leave then: Mon 1 Feb to Sun 7 Feb. Cancel that one first, or pick other days.', 'You already have leave then: Mon 1 Feb. Ask to cancel that first, or pick other days.', 'That uses 5 days and you would have 1.23 days of annual leave by then. Ask for fewer days, or talk to your manager.', 'Your sick and carer’s leave balance has not been set up yet. Ask your manager.', 'Unpaid leave does not come off your annual or sick leave.', 'This week has not finished yet. You can say it is right from Monday.']) translated(s)
  })
  it('a change to their hours, on the timecard and in the notice, keeping the manager’s own words', () => {
    const e = { type: 'edit', at: '2027-02-09T01:00:00Z', was: { clock_in: '2027-02-01T22:00:00Z', clock_out: '2027-02-02T08:15:00Z', break_minutes: 30 }, now: { clock_in: '2027-02-01T22:00:00Z', clock_out: '2027-02-02T07:00:00Z', break_minutes: 0 }, why: 'Closed at six.' }
    translated(historyLines([e], TZ)[0], ['Closed at six.']); translated(historyLines([{ ...e, why: undefined }], TZ)[0])
    const hours = hoursChanges([{ id: 's', staff_member_id: KIT, clock_in: '2027-02-01T22:00:00Z', allowances: [e, { type: 'wrong', at: '2027-02-09T02:00:00Z', day: day(2), says: {}, why: 'x' }, { type: 'wrong_answer', at: '2027-02-09T03:00:00Z', about: '2027-02-09T02:00:00Z', text: 'Seen on the door' }] }], [], TZ); expect(hours).toHaveLength(2)
    const f = { now: new Date('2027-02-10T01:00:00Z'), tz: TZ, today: day(10), weeks: [], shifts: [], open: [], requests: [], leave: [], papers: [], news: [], messages: [], queries: [], bank: [], people: [{ id: KIT, first: 'Kit', last: 'Lane' }], hours } as unknown as Facts
    for (const d of staffDrafts(f, KIT, new Map())) translated(d.body, ['Closed at six.', 'Seen on the door']); expect(known('hi', hours[0].text)).toContain('Closed at six.')
  })
  it('leave on a timecard says plainly whether it is paid', () => { for (const s of ['Annual leave, approved: paid at the base rate.', 'Annual leave, waiting for an answer: not paid until it is approved.', 'Annual leave: not paid, because casual staff do not get paid leave.', 'Unpaid leave: Aria does not pay this kind of leave by itself.']) translated(s); expect(say('zh', 'Approved, not marked as paid yet')).toContain('尚未') })
})

const get = async (url: string) => { const r = await (mine as unknown as (r: Request) => Promise<Response>)(new Request(url)); return { status: r.status, j: await r.json() as { weeks: Array<{ from: string }> } } }
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-02-10T01:00:00Z')); sms.mockClear(); out.mockClear(); vi.stubGlobal('fetch', out); vi.spyOn(console, 'error').mockImplementation(() => {})
  reset({
    businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', industry: 'cafe', business_state: 'VIC', timezone: TZ, created_at: '2026-01-01T00:00:00Z' }], pos_outlets: [{ id: 'o1', business_id: 'b1', name: 'Main', is_default: true, is_active: true }],
    staff_members: [{ id: KIT, business_id: 'b1', user_id: 'u-kit', portal_enabled: true, first_name: 'Kit', last_name: 'Lane', preferred_name: null, status: 'active', employment_type: 'full_time', pay_type: 'hourly', pay_rate_cents: 3000, start_date: '2026-01-05', custom_fields: {} }],
    // Approved three months ago: nothing but the ask itself is recent.
    staff_leave: [{ id: LEAVE, business_id: 'b1', staff_id: KIT, leave_type: 'annual', start_date: '2027-03-01', end_date: '2027-03-05', days_taken: 5, status: 'approved', notes: null, approved_at: '2026-11-01T00:00:00Z', created_at: '2026-10-30T00:00:00Z' }],
    staff_messages: [{ id: uid(90), business_id: 'b1', sender_id: KIT, recipient_id: null, subject: 'o_leave|old', body: 'x', thread_id: OWNER_THREAD, created_at: '2027-02-01T00:00:00Z', scheduled_for: '2027-02-01T00:00:00Z', sent_at: '2027-02-01T00:00:00Z' }],
    pos_rosters: [], pos_timesheets: [], staff_shifts: [], staff_availability: [], shift_swaps: [], staff_documents: [], staff_announcements: [], agent_settings: [], audit_logs: [], timesheet_edits: [], staff_leave_balances: [], pay_corrections: [], pay_periods: [], payroll_runs: [], training_enrolments: [], training_courses: [],
  })
  state.user = { id: 'u-kit' }
})
const told = () => rowsOf('staff_messages').filter(m => m.thread_id === OWNER_THREAD && m.id !== uid(90))

it('My hours shows five weeks', async () => {
  const url = readFileSync('src/app/staff/portal/timesheets/page.tsx', 'utf8').match(/const WEEKS = (\d+)/)![1]; expect(Number(url)).toBeGreaterThanOrEqual(5)
  const r = await get(`http://t/x?weeks=${url}&cards=1`); expect(r.status).toBe(200); expect(r.j.weeks.map(w => w.from)).toEqual(['2027-02-08', '2027-02-01', '2027-01-25', '2027-01-18', '2027-01-11'])
})

describe('asking to cancel approved leave', () => {
  const ask = async () => { const r = await (cancel as unknown as (r: Request) => Promise<Response>)(new Request('http://t/x', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: LEAVE, why: 'Plans changed' }) })); return r.status }
  it('puts one notice in the manager’s inbox, with who, when and why, and sends no text or email', async () => {
    expect(await ask()).toBe(200); expect(told()).toMatchObject([{ recipient_id: null, sender_id: KIT, subject: `o_leave|${LEAVE}|cancel|2027-02-10`, body: 'Kit Lane asked to cancel approved annual leave, Mon 1 Mar to Fri 5 Mar: “Plans changed”. It stands until you answer.' }])
    await ask(); await syncNotices('b1'); expect(told()).toHaveLength(1); expect(sms).not.toHaveBeenCalled(); expect(out).not.toHaveBeenCalled()   // email, push and text providers are all reached by fetch
  })
  it('an ask from long ago is not news', async () => { Object.assign(rowsOf('staff_leave')[0], { notes: withCancelAsk(null, '2027-01-20', null) }); await syncNotices('b1'); expect(told()).toEqual([]) })
})
