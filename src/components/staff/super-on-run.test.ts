// M15 — super on the payroll page and on one pay run, drawn for real: what the owner reads, and what pressing the buttons sends. Mutations S1..S6 in docs/aria/RUN-M15.md.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screens, type Answer, type Call } from '@/lib/query/screen-test-kit'
import { superForRun, withSuperSent, type SuperRun } from '@/lib/staff/pay-super'

vi.setConfig({ testTimeout: 60_000 })
type S = Awaited<ReturnType<typeof screens>>
let s: S | null = null
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-05T01:00:00Z')) })
afterEach(async () => { await s?.close(); s = null; vi.useRealTimers() })

const lines = [{ staff_member_id: 'k', staff_name: 'Kit Lane', super_cents: 3600 }, { staff_member_id: 'm', staff_name: 'Mia Tran', super_cents: 1200 }]
const people = { k: { start_date: '2026-01-05', fund: { name: 'Good Super' } }, m: { start_date: '2026-12-16', fund: null } }
let notes: string | null = null, paid: string | null = null
const run = (today = '2027-01-05') => superForRun({ id: 'r1', period_start: '2026-12-14', period_end: '2026-12-20', paid_on: '2026-12-21', marked_paid_on: paid, notes }, lines, people, today) as SuperRun
const rule = { source: 'https://www.ato.gov.au/a', late_source: 'https://www.ato.gov.au/late', read_on: '2026-12-26' }
const extras = (draft = false) => ({ run: { id: 'r1', status: draft ? 'draft' : 'approved', paid_on: draft ? null : '2026-12-21', marked_paid_on: paid }, payslips: [], leave_balances: [], missing: [], pay_notes: [], payslip_rule: '', super: { total_cents: 4800, due: null, no_fund: ['Mia Tran'], ...rule, run: draft ? null : run() }, stp: { lodging_connected: false, lodged_on: null } })
const server = (c: Call): Answer => {
  if (c.url.endsWith('/super-sent')) { const b = c.body as { on: string | null; people: string[] }; notes = withSuperSent(notes, b.people, b.on); return { body: { ok: true } } }
  return c.url.endsWith('/payslips') ? { body: extras() } : { body: {} }
}
const open = async (answer: (c: Call) => Answer) => { s = await screens(`export { PayRunExtras } from '@/components/staff/PayRunExtras'\nexport { SuperToPay } from '@/components/staff/SuperOnRun'`, answer); return s }
beforeEach(() => { notes = null; paid = null })

describe('on one pay run', () => {
  it('past the date: says so, for whom, and marking one person sends only that person', async () => {
    const k = await open(server); await k.open(k.React.createElement(k.X.PayRunExtras, { runId: 'r1' }))
    expect(k.text()).toContain('$48.00 is not marked as sent, and the date has passed. The funds had to have it by 04/01/2027.')
    expect(k.text()).toContain('Kit Lane, $36.00Good Super'); expect(k.text()).toContain('Mia Tran, $12.00No super fund recorded. Add it on their profile.'); expect(k.text()).toContain('By 21/01/2027')
    expect(k.text()).toContain('Mia Tran started in this pay or a recent one, so the first payment to their fund has 20 business days instead of 7')
    expect(k.text()).toContain('the day it was approved, because the run is not marked as paid yet'); expect(k.text()).toContain('Aria does not pay super and does not tell the fund or the ATO')
    await k.press('Mark super as sent')
    const ticks = [...k.dom.window.document.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[]; expect(ticks.map(t => t.checked)).toEqual([true, false])   // nobody without a fund is ticked for you
    await k.press('Save')
    expect(k.calls.filter(c => c.method === 'POST').map(c => [c.url, (c.body as { people: string[] }).people])).toEqual([['/api/staff/payroll/r1/super-sent', ['Kit Lane']]])
    expect(k.text()).toContain('Marked as sent on 05/01/2027, after 04/01/2027'); expect(k.text()).toContain('$12.00 for 1 of 2 people has to be in the funds by 21/01/2027.')
    await k.press('Not sent'); expect(k.calls.at(-2)!.body).toEqual({ on: null, people: ['Kit Lane'] }); expect(k.text()).toContain('the date has passed')
  })
  it('counts from the paid day once there is one; a draft has no date yet', async () => {
    paid = '2026-12-22'; const k = await open(server); await k.open(k.React.createElement(k.X.PayRunExtras, { runId: 'r1' })); expect(k.text()).toContain('Counted from 22/12/2026, the day you marked this run as paid'); await k.close()
    const d = await open(c => (c.url.endsWith('/payslips') ? { body: extras(true) } : { body: {} })); await d.open(d.React.createElement(d.X.PayRunExtras, { runId: 'r1' })); expect(d.text()).toContain('appears once the run is approved'); expect(d.text()).toContain('No super fund recorded for Mia Tran')
    expect(d.text()).not.toContain('Mark super as sent')
  })
})

describe('on the payroll page', () => {
  const page = (aside: Record<string, unknown>, runs: SuperRun[]) => (c: Call): Answer => (c.url === '/api/staff/payroll/super' ? { body: { today: '2027-01-05', week_to: '2027-01-10', worked_from: '2026-12-09', runs, aside, rule } } : { body: {} })
  it('what to keep aside with its parts, who could not be counted, and the late run', async () => {
    const k = await open(page({ owed_cents: 4800, draft_cents: 0, worked_cents: 1300, rostered_cents: 900, total_cents: 7000, unknown: ['Al Fox', 'Bo Ray'] }, [run()])); await k.open(k.React.createElement(k.X.SuperToPay))
    expect(k.text()).toContain('Keep $70.00 aside for super'); expect(k.text()).toContain('Hours worked since, not on a pay run (an estimate)$13.00'); expect(k.text()).not.toContain('Pay runs not approved yet')
    expect(k.text()).toContain('Not counted, because their hours have no pay rate: Al Fox and Bo Ray. The real figure is higher.'); expect(k.dom.window.document.querySelector('[role=alert]')!.textContent).toBe('$48.00 on 1 pay run is past its date and not marked as sent.')
    expect([...k.dom.window.document.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['/dashboard/staff/payroll/r1'])
  })
  it('all sent, and an answer that did not come', async () => {
    notes = withSuperSent(null, ['Kit Lane', 'Mia Tran'], '2026-12-30'); const none = { owed_cents: 0, draft_cents: 0, worked_cents: 0, rostered_cents: 0, total_cents: 0, unknown: [] }
    const k = await open(page(none, [run()])); await k.open(k.React.createElement(k.X.SuperToPay)); expect(k.text()).toContain('No super to keep aside right now'); expect(k.text()).toContain('Super is marked as sent on every approved pay run'); await k.close()
    const f = await open(() => ({ status: 500, body: { error: 'x' } })); await f.open(f.React.createElement(f.X.SuperToPay)); for (let i = 0; i < 20 && !f.text().includes('could not'); i++) await f.settle(500); expect(f.text()).toContain('Super could not be worked out just now'); expect(f.text()).not.toContain('No super to keep aside')
  })
})
