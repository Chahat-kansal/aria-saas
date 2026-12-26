import { execSync } from 'child_process'
import { existsSync, readFileSync } from 'fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** M16 — the list of what Aria decides about people is true to the code, and each switch says what the code that acts would do. Mutations D1..D12 in docs/aria/RUN-M16.md. */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('@/lib/staff/team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f }))
import { GET } from '@/app/api/aria/decides/route'
import { reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { screens, type Answer, type Call } from '@/lib/query/screen-test-kit'
import { DECIDES, standing } from './decides'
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
  it('plain words: no long dashes, nothing about law, and hiring says a person decides', () => {
    const words = JSON.stringify(DECIDES.map(({ code: _c, ...d }) => d)); expect(words).not.toMatch(/—|compliant|legal|privacy act|guarantee/i)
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
    rowsOf('pos_loyalty_config').push({ business_id: 'b1', program_type: 'points', birthday_enabled: true, winback_enabled: true, fraud_auto_hold: true }); Object.assign(rowsOf('businesses')[0], { review_auto_request_enabled: true, loyalty_points_expiry_months: 0 })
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
    state.fail = t => (t === 'pos_loyalty_config' ? 'down' : null); expect(await decidesNow('b1')).toMatchObject({ swap_auto: 'off', birthday: 'unknown', winback: 'unknown', loyalty_hold: 'unknown', points_expiry: 'unknown' }); state.fail = null
    const get = GET as unknown as () => Promise<Response>; expect((await get()).status).toBe(200); state.user = { id: 'u-else' }; const no = await get(); expect(no.status).toBeGreaterThanOrEqual(400); expect(await no.json()).not.toHaveProperty('now')
  })
})

describe('the page', () => {
  let k: Awaited<ReturnType<typeof screens>> | null = null
  afterEach(async () => { await k?.close(); k = null })
  const open = async (answer: (c: Call) => Answer) => { k = await screens(`export { WhatAriaDecides } from '@/components/settings/WhatAriaDecides'`, answer); await k.open(k.React.createElement(k.X.WhatAriaDecides)); return k }
  const rows = (s: NonNullable<typeof k>) => Object.fromEntries([...s.dom.window.document.querySelectorAll('[data-testid=decides]')].map(e => [e.getAttribute('data-id'), e.getAttribute('data-decides')]))
  it('shows every row with who decides, and can show only Aria’s', async () => {
    const now = await decidesNow('b1'), s = await open(() => ({ body: { now: { ...now, swap_auto: 'on' } } })), all = rows(s)
    expect(Object.keys(all)).toHaveLength(DECIDES.length); expect(all).toMatchObject({ swap: 'aria', 'timesheet-auto': 'you', hiring: 'you', 'late-alert': 'you', 'early-finish': 'you', 'no-show': 'aria', 'review-nightly': 'aria' })
    const aria = Object.values(all).filter(x => x === 'aria').length; expect(s.text()).toContain(`Aria decides ${aria} of ${DECIDES.length} by itself.`)
    await s.press('Aria decides'); expect(Object.values(rows(s))).toEqual(Array(aria).fill('aria')); await s.press('You decide'); expect(Object.keys(rows(s))).toHaveLength(DECIDES.length - aria)
    expect(s.text()).toContain('It is not a privacy notice')
  })
  it('switches that could not be read are said, and never shown as off', async () => {
    const s = await open(() => ({ status: 500, body: { error: 'x' } })); for (let i = 0; i < 20 && !s.text().includes('could not be read'); i++) await s.settle(500)
    expect(s.text()).toContain('Your switches could not be read'); expect(rows(s)).toMatchObject({ swap: 'unknown', tiers: 'aria', roster: 'you' }); expect(s.text()).not.toContain('by itself. ')
  })
})
