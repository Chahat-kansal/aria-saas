import { execSync } from 'child_process'
import { existsSync, readFileSync } from 'fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** M16 — the list of what Aria decides about people is true to the code, and each switch says what the code that acts would do. Mutations D1..D14 and E1..E6 in docs/aria/RUN-M16B.md. */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('@/lib/staff/team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
import { GET } from '@/app/api/compliance/auto-decisions/route'
import { reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { screens, type Answer, type Call } from '@/lib/query/screen-test-kit'
import { DECIDES, policyWords, standing, type Now, type SwitchKey } from './decides'
import { decidesNow } from './decides-load'

vi.setConfig({ testTimeout: 60_000 })
const read = (f: string) => readFileSync(f, 'utf8')

describe('the list', () => {
  it('names real code: every file is there and still holds the words each row rests on', () => {
    const gone = DECIDES.flatMap(d => d.code.filter(c => !existsSync(c.file) || !read(c.file).includes(c.has)).map(c => `${d.id}: ${c.file} no longer has "${c.has}"`))
    expect(gone).toEqual([]); expect(new Set(DECIDES.map(d => d.id)).size).toBe(DECIDES.length)
  })
  it('each row opens a page that exists, says what is used, and a switched row names its switch', () => {
    for (const d of DECIDES) {
      if (d.page) expect(existsSync(`src/app${d.page.href}/page.tsx`), d.page.href).toBe(true)
      expect(d.uses.length, d.id).toBeGreaterThan(0); expect(d.code.length, d.id).toBeGreaterThan(0)
      if (d.how === 'switch') expect(d.switch, d.id).toBeTruthy()
    }
  })
  it('anything that messages customers on a timer or as an agent is on it', () => {
    /** Looked at, and nobody is chosen. */
    const NOBODY_CHOSEN: Record<string, string> = { 'src/lib/community/digest.ts': 'goes to every member who agreed to email' }
    const senders = execSync(`grep -rlE "category: 'marketing'" src/app/api/cron src/app/api/reviews src/lib/agents src/lib/loyalty src/lib/community --include=*.ts`).toString().trim().split('\n').filter(f => !f.includes('.test.'))
    const listed = new Set(DECIDES.flatMap(d => d.code.map(c => c.file)))
    expect(senders.length).toBeGreaterThan(4)
    expect(senders.filter(f => !listed.has(f) && !NOBODY_CHOSEN[f])).toEqual([])
  })
  it('a new automatic switch cannot appear without someone deciding whether it belongs here', () => {
    const keys = (f: string) => [...read(f).matchAll(/^\s+(\w*auto\w*|block_\w+|publish)\??: /gm)].map(m => m[1])
    expect([...new Set([...keys('src/lib/staff/team-rules.ts'), ...keys('src/lib/staff/early-pay.ts'), ...keys('src/lib/staff/auto-roster.ts')])].sort())
      .toEqual(['auto_approve', 'block_lapsed', 'block_over_38', 'block_rest', 'block_training', 'publish', 'swap_auto', 'swap_auto_max_cents', 'timesheet_auto_approve'])
  })
  it('plain words: no long dashes, nothing about law, and hiring says a person decides', () => {
    const words = JSON.stringify(DECIDES.map(({ code: _c, policy: _p, ...d }) => d)); expect(words).not.toMatch(/—|compliant|legal|privacy act|guarantee/i)
    expect(DECIDES.find(d => d.id === 'hiring')).toMatchObject({ how: 'suggests' }); expect(DECIDES.filter(d => d.who === 'applicants')).toHaveLength(1)
  })
  it('the one word on a row', () => {
    expect(standing({ how: 'alone' })).toEqual({ label: 'Aria decides', decides: 'aria' }); expect(standing({ how: 'alone' }, 'off')).toEqual({ label: 'Off', decides: 'you' })
    expect(standing({ how: 'switch' }, 'on').decides).toBe('aria'); expect(standing({ how: 'switch' }, 'off').label).toBe('Off: you decide'); expect(standing({ how: 'suggests' }, 'on').decides).toBe('you')
    for (const how of ['alone', 'switch'] as const) expect(standing({ how }, 'unknown').decides).toBe('unknown'); expect(standing({ how: 'suggests' }, 'unknown').decides).toBe('you')
  })
})

const row = (agent_type: string, config: unknown, x: object = {}) => ({ business_id: 'b1', agent_type, enabled: false, mode: null, config, ...x })
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  reset({ businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true, name: 'Shop', review_auto_request_enabled: false, loyalty_points_expiry_months: null }], agent_settings: [], pos_loyalty_config: [], staff_members: [] })
})
describe('what is on now', () => {
  it('nothing set: only what runs without a switch is on', async () => {
    const n = await decidesNow('b1'); expect(Object.entries(n).filter(([, v]) => v !== 'off')).toEqual([['review_requests', 'on'], ['points_expiry', 'on']])
  })
  it('each switch, as the owner sets it', async () => {
    rowsOf('agent_settings').push(
      row('team_rules', { swap_auto: true, timesheet_auto_approve: true, tell_owner_late: true, block_rest: true }), row('auto_roster', { on: true, publish: true }), row('team_app', { open_rules: { s1: { auto: true } } }),
      row('early_pay', { settings: { on: true, auto_approve: true } }), row('team_hiring', { settings: { on: true, ai_on: true } }), row('inbox', { auto_reply: { sms: true } }), row('council', {}, { enabled: true, mode: 'auto' }),
      row('clv', { mode: 'auto' }, { enabled: true, mode: 'auto' }), row('flash_revenue', { mode: 'auto' }, { enabled: true, mode: 'auto' }), row('labour_optimisation', { mode: 'auto', send_texts: true }, { enabled: true, mode: 'auto' }), row('reputation_defence', {}, { enabled: false }),
    )
    rowsOf('pos_loyalty_config').push({ business_id: 'b1', program_enabled: true, program_type: 'points', birthday_enabled: true, winback_enabled: true, fraud_auto_hold: true }); Object.assign(rowsOf('businesses')[0], { enterprise_policies: { alcohol_hours: { mode: 'warn', days: Array(7).fill({ open: '10:00', close: '23:00' }) } }, review_auto_request_enabled: true, loyalty_points_expiry_months: 0 })
    const n = await decidesNow('b1'); expect(Object.entries(n).filter(([, v]) => v !== 'on')).toEqual([['review_requests', 'off'], ['points_expiry', 'off']])
  })
  it('a part switch is not the whole: publish without build, auto on an agent that is off, texts without auto, loyalty off, another shop’s settings', async () => {
    rowsOf('agent_settings').push(row('auto_roster', { on: false, publish: true }), row('early_pay', { settings: { on: false, auto_approve: true } }), row('clv', { mode: 'auto' }, { enabled: false }), row('labour_optimisation', { mode: 'suggest', send_texts: true }, { enabled: true }), { ...row('team_rules', { swap_auto: true }), business_id: 'b2' })
    rowsOf('pos_loyalty_config').push({ business_id: 'b1', program_type: 'off', birthday_enabled: true, winback_enabled: true })
    expect(await decidesNow('b1')).toMatchObject({ roster_publish: 'off', early_pay_auto: 'off', clv_auto: 'off', early_finish_text: 'off', swap_auto: 'off', birthday: 'off', winback: 'off' })
  })
  it('an agent’s own Auto is not enough: the shop-wide setting has to say so too', async () => { rowsOf('agent_settings').push(row('clv', { mode: 'auto' }, { enabled: true, mode: 'suggest' })); expect((await decidesNow('b1')).clv_auto).toBe('off'); rowsOf('agent_settings')[0].mode = 'auto'; expect((await decidesNow('b1')).clv_auto).toBe('on') })
  it('what could not be read is unknown, not off; and it is the owner’s only', async () => {
    state.fail = t => (t === 'agent_settings' ? 'down' : null); expect(await decidesNow('b1')).toMatchObject({ swap_auto: 'unknown', roster_publish: 'unknown', review_requests: 'unknown', open_first: 'unknown', birthday: 'off', points_expiry: 'on' })
    state.fail = t => (t === 'pos_loyalty_config' ? 'down' : null); expect(await decidesNow('b1')).toMatchObject({ swap_auto: 'off', birthday: 'unknown', winback: 'unknown', loyalty_hold: 'unknown', loyalty: 'unknown', points_expiry: 'unknown' }); expect(await (await (GET as unknown as () => Promise<Response>)()).json()).toMatchObject({ words: null }); state.fail = null
    const get = GET as unknown as () => Promise<Response>; expect((await get()).status).toBe(200); state.user = { id: 'u-else' }; const no = await get(); expect(no.status).toBeGreaterThanOrEqual(400); expect(await no.json()).not.toHaveProperty('now')
  })
})

describe('the words for the owner’s own policy, as approved on 1 Jan 2027', () => {
  const now = (...on: SwitchKey[]) => Object.fromEntries((['sheet_auto', 'swap_auto', 'early_pay', 'early_pay_auto', 'roster_build', 'roster_publish', 'hard_stops', 'hiring_ai', 'loyalty', 'birthday'] as SwitchKey[]).map(k => [k, on.includes(k) ? 'on' : 'off'])) as Record<SwitchKey, Now>
  it('says nothing when nothing is on, only what is on when something is, and nothing at all when a switch could not be read', () => {
    expect(policyWords(now(), 'Sip', null)).toBe(''); expect(policyWords(now('birthday'), 'Sip', null)).toBe('')
    expect(policyWords(now('sheet_auto', 'loyalty'), 'Sip', 'hi@sip.test')).toBe(`Automated decisions

Sip uses a computer program called Aria to help run the business.

The program makes these decisions by itself, following rules we set:
- approving a staff timesheet, when the hours worked match the roster closely

The program helps with these, and a person decides:
- flagging unusual activity on a loyalty account, which a person looks into

To do this it uses rostered shifts, clock-in and clock-out times, breaks, points earned and used, referrals and contact details shared between accounts.

If one of these decisions affects you, you can ask for a person to look at it again: hi@sip.test.`)
    expect(policyWords({ ...now('sheet_auto'), loyalty: 'unknown' }, 'Sip', null)).toBeNull()
  })
  it('everything on: the approved sentences in the approved order; a drafted roster only while it is not published by itself', () => {
    expect(policyWords(now('sheet_auto', 'swap_auto', 'early_pay', 'early_pay_auto', 'roster_build', 'roster_publish', 'hard_stops', 'hiring_ai', 'loyalty'), '', null)!.split('\n').filter(l => l.startsWith('- '))).toEqual([
      '- approving a staff timesheet, when the hours worked match the roster closely', '- approving a shift swap that both staff members have agreed to', '- approving a staff request to be paid early for wages already earned, inside limits we set',
      '- refusing a staff request for early pay that is over limits we set', '- deciding who is rostered to work, and when', '- refusing a shift swap or an open shift that would break a rest, hours, certificate or training rule',
      '- picking out what a job applicant wrote about the things we are looking for, which a person reads before deciding', '- flagging unusual activity on a loyalty account, which a person looks into'])
    expect(policyWords(now('roster_build'), '', null)).toContain('- drafting the staff roster, which a manager checks and publishes')
  })
})

describe('the page', () => {
  let k: Awaited<ReturnType<typeof screens>> | null = null
  afterEach(async () => { await k?.close(); k = null })
  const open = async (answer: (c: Call) => Answer) => { k = await screens(`export { default as Decisions } from '@/app/dashboard/compliance/decisions/page'`, answer); await k.open(k.React.createElement(k.X.Decisions)); return k }
  const rows = (s: NonNullable<typeof k>) => Object.fromEntries([...s.dom.window.document.querySelectorAll('[data-testid=decision]')].map(e => [e.getAttribute('data-id'), e.getAttribute('data-decides')]))
  it('shows every row with who decides, and can show only Aria’s', async () => {
    const now = await decidesNow('b1'), s = await open(() => ({ body: { now: { ...now, swap_auto: 'on' }, words: 'Automated decisions' } })), all = rows(s)
    expect(Object.keys(all)).toHaveLength(DECIDES.length); expect(all).toMatchObject({ swap: 'aria', 'timesheet-auto': 'you', hiring: 'you', 'late-alert': 'you', 'early-finish': 'you', 'no-show': 'aria', 'review-nightly': 'aria', 'age-check': 'aria', 'alcohol-hours': 'you' })
    const aria = Object.values(all).filter(x => x === 'aria').length; expect(s.text()).toContain(`Aria makes ${aria} kinds of decision about people by itself`)
    await s.press('Aria decides'); expect(Object.values(rows(s))).toEqual(Array(aria).fill('aria')); await s.press('You decide'); expect(Object.keys(rows(s))).toHaveLength(DECIDES.length - aria)
    expect(s.text()).toContain('Have your lawyer check the wording'); expect(s.text()).toContain('Copy the words'); expect(s.text()).toContain(`The words cover 9 of the ${DECIDES.length} decisions above`)
  })
  it('switches that could not be read are said, and never shown as off', async () => {
    const s = await open(() => ({ body: { now: { ...Object.fromEntries(DECIDES.flatMap(d => (d.switch ? [[d.switch, 'off']] : []))), swap_auto: 'unknown' }, words: null } }))
    expect(s.text()).toContain('Some of your switches could not be read'); expect(rows(s)).toMatchObject({ swap: 'unknown', tiers: 'aria', roster: 'you' }); expect(s.text()).toContain('the words might leave something out'); await s.close(); k = null
    const f = await open(() => ({ status: 500, body: { error: 'x' } })); for (let n = 0; n < 20 && !f.text().includes('Try again'); n++) await f.settle(500); expect(f.text()).toContain('Try again'); expect(rows(f)).toEqual({})
  })
})
