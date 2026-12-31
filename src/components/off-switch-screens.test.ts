// MS-OFF-SWITCH — the screens: the question about unmarked bookings, the hold on the loyalty page and at the till, and an agent's button that shows what is saved.
import { readFileSync } from 'fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { screens, type Answer, type Call } from '@/lib/query/screen-test-kit'
vi.setConfig({ testTimeout: 60_000 })
let k: Awaited<ReturnType<typeof screens>> | null = null
afterEach(async () => { await k?.close(); k = null })
const open = async (what: string, props: object, answer: (c: Call) => Answer) => { const [name, from] = what.split(' from '); k = await screens(`export { ${name} } from '${from}'`, answer); await k.open(k.React.createElement(k.X[name.split(' as ').pop()!], props)); return k }
const posts = (s: NonNullable<typeof k>) => s.calls.filter(c => c.method === 'POST').map(c => [c.url, c.body])

describe('"Needs you"', () => {
  const base = { today: '2027-02-10', timezone: 'x', cant_work: [], requests: [], with_colleague: 0, open: [], not_confirmed: [], late_now: [], on_now: [], leave: [], papers: [], dates: [], built: [], super: null, sheets: { look: 0, clean: 0, weeks: [] }, labour: { from: '', to: '', worked_cents: 0, unknown_pay: 0, hours: 0, sales: 0, pct: null, days: [] } }
  const b = (n: number) => ({ id: 'id' + n, name: 'Guest ' + n, time: '19:00' })
  it('asks in one line, with one tap for each answer', async () => {
    let unmarked: object | null = { day: '2027-02-09', bookings: [b(1), b(2), b(3)] }
    const s = await open('NeedsYou from @/components/staff/NeedsYou', { venue: 'Shop' }, c => { if (c.url === '/api/bookings/unmarked') { unmarked = null; return { body: { ok: true, changed: 3 } } } return { body: { ...base, unmarked } } })
    expect(s.text()).toContain('3 bookings yesterday were not marked: did they come?'); expect(s.text()).toContain('Guest 1 19:00, Guest 2 19:00, Guest 3 19:00'); await s.press('None came')
    expect(posts(s)).toEqual([['/api/bookings/unmarked', { day: '2027-02-09', ids: ['id1', 'id2', 'id3'], came: false }]]); expect(s.text()).not.toContain('were not marked')
  })
  it('one booking, and an older day', async () => {
    const s = await open('NeedsYou from @/components/staff/NeedsYou', { venue: 'Shop' }, () => ({ body: { ...base, unmarked: { day: '2027-02-07', bookings: [b(1)] } } })); expect(s.text()).toMatch(/1 booking on Sun,? 7 Feb was not marked: did they come\?/); await s.press('Came'); expect(posts(s)[0][1]).toMatchObject({ came: true })
  })
})
describe('holding points', () => {
  const page = (hold_on: boolean | null) => (c: Call): Answer => (c.url === '/api/loyalty/fraud' && c.method === 'POST' ? { body: { ok: true } } : c.url === '/api/loyalty/fraud' ? { body: { hold_on, flags: [{ id: 'f', customer_name: 'Dot', flag_type: 'point_spike', details: {}, resolved: false }] } } : { body: { rules: [] } })
  const box = (s: NonNullable<typeof k>) => [...s.dom.window.document.querySelectorAll('input[type=checkbox]')].at(-1) as HTMLInputElement
  it('says what it does, on and off, and saves the switch', async () => {
    const s = await open('RewardRulesTab from @/components/dashboard/LoyaltyExtensions', {}, page(false)); expect(s.text()).toContain('They do not stop a member earning or spending points.'); expect(s.text()).not.toContain('points on hold')
    await s.run(() => box(s).click()); expect(posts(s)).toEqual([['/api/loyalty/fraud', { action: 'hold', on: true }]]); expect(s.text()).toContain('still earns but cannot spend'); expect(s.text()).toContain('points on hold')
  })
  it('a setting that was not read is not shown as off', async () => { const s = await open('RewardRulesTab from @/components/dashboard/LoyaltyExtensions', {}, page(null)); expect(s.text()).toContain('This setting could not be read'); expect(box(s).disabled).toBe(true) })
  it('the till offers a held member no reward and says why; anyone else as before', async () => {
    const what = 'CustomerLookupBar from @/components/pos/CustomerLookupBar', who = { id: 'c1', name: 'Dot', phone: null, email: null, points_balance: 500, stamps_count: 10, total_spent: 0, visit_count: 0, last_visit_at: null, tags: [], loyalty_tier: null, preload_balance: 0, stamp_reward_ready: true }
    const cfg = (held: string[]) => ({ program_type: 'points', points_per_dollar: 1, stamps_to_reward: 10, stamp_reward_text: 'Free tea', point_value_cents: 1, held, rewards: [{ id: 'r', label: 'Muffin', cost: 100, product_id: 'p', items: { product_ids: ['p'], category_ids: [] } }] }), src = readFileSync('src/components/pos/CustomerLookupBar.tsx', 'utf8')
    const name = /export default/.test(src) ? 'default as CustomerLookupBar from @/components/pos/CustomerLookupBar' : what
    let s = await open(name, { selected: who, loyaltyConfig: cfg([]), onSelect() {}, onRedeem() {} }, () => ({ body: {} })); expect(s.text()).toContain('Muffin'); await s.close(); k = null
    s = await open(name, { selected: who, loyaltyConfig: cfg(['c1']), onSelect() {}, onRedeem() {} }, () => ({ body: {} })); expect(s.text()).not.toContain('Muffin'); expect(s.text()).toContain('Points on hold')
    for (const t of ['terminal', 'terminal-next']) expect(readFileSync(`src/app/pos/(fullscreen)/${t}/page.tsx`, 'utf8'), t).toMatch(/const canRedeem = .*!heldAtTill\(loyaltyConfig, customer\.id\)/)
  })
})
describe('the Agents page', () => {
  it('shows an agent that is off as off, and puts the button back when a save fails', async () => {
    let ok = true; const s = await open('default as Agents from @/app/dashboard/agents/page', {}, c => (c.url === '/api/agents/council/settings' ? c.method === 'PATCH' ? { status: ok ? 200 : 500, body: ok ? {} : { error: 'no' } } : { body: { settings: null, off: ['clv'] } } : { status: 404, body: {} }))
    const sw = (l: string) => s.dom.window.document.querySelector(`[role=switch][aria-label="${l}"]`) as HTMLButtonElement
    if (!sw('Pricing')) { const tab = [...s.dom.window.document.querySelectorAll('button')].find(b => /agents/i.test(b.textContent ?? '')); if (tab) await s.run(() => tab.click()) }
    await s.settle(100); expect(sw('Customer Lifetime Value').getAttribute('aria-checked')).toBe('false'); expect(sw('Pricing').getAttribute('aria-checked')).toBe('true')
    await s.run(() => sw('Pricing').click()); expect(sw('Pricing').getAttribute('aria-checked')).toBe('false'); expect(s.calls.find(c => c.method === 'PATCH')!.body).toEqual({ agent_type: 'pricing', config: { enabled: false } })
    await s.run(() => sw('Scheduled Posts').click()); expect(s.calls.filter(c => c.method === 'PATCH').at(-1)!.body).toEqual({ agent_type: 'social_posts', config: { enabled: false } })   // the name the post job asks
    expect(readFileSync('src/app/api/cron/publish-scheduled/route.ts', 'utf8')).toContain("agentOn(b, 'social_posts')")
    ok = false; await s.run(() => sw('Smart Reorder').click()); await s.settle(200); expect(sw('Smart Reorder').getAttribute('aria-checked')).toBe('true')
  })
})
