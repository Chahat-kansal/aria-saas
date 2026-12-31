// M15B — the Super page drawn for real: who has no fund, marking some people, what to keep aside, and dates that may move. Mutations S1..S5 in docs/aria/RUN-M15B.md.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screens, type Answer, type Call } from '@/lib/query/screen-test-kit'
import { owing, superPays, withPeopleSent, type SuperPay } from '@/lib/staff/super-due'

vi.setConfig({ testTimeout: 60_000 })
type S = Awaited<ReturnType<typeof screens>>
let s: S | null = null, notes: string | null = null, paid = '2026-12-21'
beforeEach(() => { notes = null; paid = '2026-12-21' })
afterEach(async () => { await s?.close(); s = null })
const K = ['Kit Lane', 'Mia Tran']
const pays = (): SuperPay[] => superPays([{ id: 'r1', period_start: '2026-12-14', period_end: '2026-12-20', status: 'approved', approved_on: paid, notes, line_items: [{ staff_member_id: 'k', staff_name: 'Kit Lane', super_cents: 3600 }, { staff_member_id: 'm', staff_name: 'Mia Tran', super_cents: 1200 }] }], { k: '2026-01-05', m: '2026-12-16' }, '2026-12-22', { k: 'Good Super' })
const NONE = { owed_cents: 0, draft_cents: 0, worked_cents: 0, rostered_cents: 0, total_cents: 0, unknown: [] as string[] }
const view = (aside: Partial<typeof NONE> = {}, rostered: unknown[] = []) => { const p = pays(), o = owing(p); return { today: '2026-12-22', week_to: '2026-12-27', pays: p, owed_cents: o.cents, late: o.late, next: o.next, aside: { ...NONE, ...aside }, coming: { building_cents: 0, building_hours: 0, unpriced_hours: 0, rostered, rate_pct: 12 }, source: 'https://www.ato.gov.au/a', read_on: '2026-12-27' } }
const server = (c: Call): Answer => { if (c.method === 'POST') { const b = c.body as { sent_on: string | null; people?: string[] }; notes = withPeopleSent(notes, K, b.people ?? K, b.sent_on); return { body: { ok: true } } } return { body: view() } }
const open = async (answer: (c: Call) => Answer) => { s = await screens(`export { SuperDue } from '@/components/staff/SuperDue'`, answer); await s.open(s.React.createElement(s.X.SuperDue)); return s }
const posts = (k: S) => k.calls.filter(c => c.method === 'POST').map(c => c.body)

describe('the Super page', () => {
  it('names who has no fund, and marking one person leaves the other to send', async () => {
    const k = await open(server); expect(k.text()).toContain('$48.00 in super, due by Monday 4 January'); expect(k.text()).toContain('No super fund on file for Mia Tran. Add it on their profile.'); expect(k.text()).toContain('Mia Tran is new, so their $12.00 has until 21 Jan')
    await k.press('I’ve sent it'); const ticks = [...k.dom.window.document.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[]; expect(ticks.map(t => t.checked)).toEqual([true, true]); expect(k.text()).toContain('Kit Lane, $36.00, Good Super')
    ticks[1].click(); await k.settle(50); await k.press('Save')
    expect(posts(k)).toEqual([{ run_id: 'r1', sent_on: '2026-12-22', people: ['Kit Lane'] }]); expect(k.text()).toContain('$12.00 in super, due by Thursday 21 January'); expect(k.text()).toContain('$12.00 still to send, for Mia Tran.')
    await k.press('I’ve sent it'); await k.press('Not sent'); expect(posts(k)[1]).toEqual({ run_id: 'r1', sent_on: null, people: ['Kit Lane'] }); expect(k.text()).toContain('$48.00 in super')
  })
  it('everybody ticked is sent as the whole pay, the way it always was', async () => { const k = await open(server); await k.press('I’ve sent it'); await k.press('Save'); expect(posts(k)).toEqual([{ run_id: 'r1', sent_on: '2026-12-22' }]); expect(k.text()).toContain('All super is marked as sent'); expect(k.text()).not.toContain('No super fund on file') })
  it('what to keep aside, estimates marked, who could not be counted, later weeks apart', async () => {
    const k = await open(() => ({ body: view({ owed_cents: 4800, worked_cents: 1300, rostered_cents: 900, total_cents: 7000, unknown: ['Al Fox', 'Bo Ray'] }, [{ week_start: '2026-12-28', cents: 2200 }]) })); const t = k.text()
    expect(t).toContain('Keep $70.00 aside for super'); expect(t).toContain('Approved pays, not marked as sent$48.00'); expect(t).toContain('Worked, not on a pay run yetAbout $13.00'); expect(t).toContain('Shifts still to come this weekAbout $9.00'); expect(t).not.toContain('Pay runs not approved yet')
    expect(t).toContain('Not counted, because their hours have no pay rate: Al Fox and Bo Ray. The real amount is higher.'); expect(t).toContain('week of 28 DecAbout $22.00')
  })
  it('nobody’s pay is known: it says so instead of $0', async () => { const k = await open(() => ({ body: view({ unknown: ['Al Fox'] }) })); expect(k.text()).toContain('What to keep aside is not known yet'); expect(k.text()).not.toContain('Keep $0.00') })
  it('holidays not published yet are mentioned only when they matter', async () => {
    const a = await open(server); expect(a.text()).not.toContain('not published yet'); await a.close(); paid = '2028-02-01'; const b = await open(server); expect(b.text()).toContain('Some public holidays in those days are not published yet, so the real last day may be later, never earlier.')
  })
})
