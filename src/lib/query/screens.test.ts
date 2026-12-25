// M23 phase 3 — the founder's own complaints, on the real screens: press the real button, look at the other screen.
//   "I changed my hours and the roster did not see them" · "approve did nothing and stayed pending" · "it reverts"
import { afterEach, describe, expect, it, vi } from 'vitest'
import { A, screens, type Answer, type Call } from './screen-test-kit'

vi.setConfig({ testTimeout: 30_000 })
type S = Awaited<ReturnType<typeof screens>>
let s: S | null = null
afterEach(async () => { await s?.close(); s = null })
const start = async (imports: string, answer: (c: Call) => Answer) => (s = await screens(imports, answer))
/** Two screens the owner moves between, as the dashboard's pages are: only one is drawn, the frame around them stays. */
const walk = (k: S, pages: Record<string, () => import('react').ReactElement>) => { let go!: (p: string) => void; const W = () => { const [at, set] = k.React.useState(Object.keys(pages)[0]); go = set; return k.React.createElement(k.React.Fragment, { key: at }, pages[at]()) }; return { el: k.React.createElement(W), to: (p: string) => k.run(() => go(p)) } }

describe('hours changed in Settings are what the roster works from', () => {
  const week = Array.from({ length: 7 }, (_, d) => ({ day_of_week: d, open_time: '07:00:00', close_time: '15:00:00', is_closed: false }))
  const server = () => {
    let hours = week, zone = 'Australia/Melbourne'
    return (c: Call): Answer => {
      if (c.url === '/api/settings/trading-hours' && c.method === 'PUT') {
        const b = c.body as { days: Array<{ day_of_week: number; open: string; close: string; is_closed: boolean }>; timezone?: string }
        hours = b.days.map(d => ({ day_of_week: d.day_of_week, open_time: d.open + ':00', close_time: d.close + ':00', is_closed: d.is_closed }))
        const changed = !!b.timezone && b.timezone !== zone; if (b.timezone) zone = b.timezone
        return { body: { ok: true, hours, timezone_changed: changed } }
      }
      if (c.url === '/api/settings/trading-hours') return { body: { hours, timezone: zone } }
      if (c.url === '/api/other') { hours = hours.map(h => (h.day_of_week === 3 ? { ...h, close_time: '20:00:00' } : h)); return { body: { ok: true } } }   // someone else changes Wednesday
      if (c.url.startsWith('/api/roster-hours')) return { body: { open: hours.map(h => h.open_time).sort().at(-1)!.slice(0, 5) } }
      return { body: {} }
    }
  }
  // What the roster shows of the hours is worked out by its own route; this stands in for that one line of it.
  const RosterHours = (k: S) => function R() { const r = k.X.useRead('/api/roster-hours'); return k.React.createElement('p', { id: 'roster' }, 'Roster opens ' + (r.data?.open ?? '…')) }

  it('both on screen: saved, and the roster line changes at once', async () => {
    const k = await start(`export { TradingHoursEditor } from '@/components/settings/TradingHoursEditor'`, server())
    await k.open(k.React.createElement(k.X.TradingHoursEditor), k.React.createElement(RosterHours(k)))
    expect(k.text()).toContain('Roster opens 07:00')
    await k.set(k.dom.window.document.querySelector('[aria-label="Monday opening time"]'), '10:00')
    expect(k.text()).toContain('Roster opens 07:00')   // not saved yet
    await k.press('Save trading hours')
    expect(k.text()).toContain('Trading hours saved'); expect(k.text()).toContain('Roster opens 10:00')
  })
  it('one after the other, inside the ten seconds an answer is kept: still the new hours', async () => {
    const k = await start(`export { TradingHoursEditor } from '@/components/settings/TradingHoursEditor'`, server())
    const w = walk(k, { roster: () => k.React.createElement(RosterHours(k)), settings: () => k.React.createElement(k.X.TradingHoursEditor) })
    await k.open(w.el); expect(k.text()).toContain('Roster opens 07:00')
    await w.to('settings')
    await k.set(k.dom.window.document.querySelector('[aria-label="Monday opening time"]'), '09:00'); await k.press('Save trading hours')
    await w.to('roster'); expect(k.text()).toContain('Roster opens 09:00')
    await w.to('settings'); expect((k.dom.window.document.querySelector('[aria-label="Monday opening time"]') as HTMLSelectElement).value).toBe('09:00')
  })
  it('the roster page itself: "What Aria will use" follows, left open or come back to', async () => {
    const real = server(); let now = '07:00'
    const k = await start(`export { TradingHoursEditor } from '@/components/settings/TradingHoursEditor'\nexport { default as Panel } from '@/components/staff/RosterDraftPanel'`, c => {
      if (c.url.startsWith('/api/aria/roster/inputs')) return { body: { inputs: { days: [{ date: '2026-12-28', weekday: 'Monday', status: 'open', open: now, close: '15:00', holiday: null }], staff: [], leave: [], sales_weekdays: [] } } }
      if (c.url === '/api/aria/roster') return { body: { rosters: [] } }
      if (c.method === 'PUT') now = (c.body as { days: Array<{ open: string }> }).days[0].open
      return real(c)
    })
    const panel = () => k.React.createElement(k.X.Panel, { key: 'p', weekStart: '2026-12-28', hasShifts: false, busy: false, extras: null, onDraft() {}, onUseOlder() {} }), editor = () => k.React.createElement(k.X.TradingHoursEditor, { key: 'e' })
    const w = walk(k, { both: () => k.React.createElement('div', null, panel(), editor()), settings: editor, roster: panel })
    const monday = async (t: string) => { await k.set(k.dom.window.document.querySelector('[aria-label="Monday opening time"]'), t); await k.press('Save trading hours') }
    await k.open(w.el); expect(k.text()).toContain('Mon 07:00–15:00')
    await monday('09:00'); expect(k.text()).toContain('Mon 09:00–15:00')
    await w.to('settings'); await monday('10:00'); await w.to('roster'); expect(k.text()).toContain('Mon 10:00–15:00')
  })
  it('hours half-changed are not read over by a newer answer', async () => {
    const k = await start(`export { TradingHoursEditor } from '@/components/settings/TradingHoursEditor'`, server())
    await k.open(k.React.createElement(k.X.TradingHoursEditor))
    await k.set(k.dom.window.document.querySelector('[aria-label="Monday opening time"]'), '11:00')
    await k.run(() => k.X.saveFetch('/api/other', { method: 'POST', body: '{}' }))
    expect(k.asked('/api/settings/trading-hours')).toBe(2)
    expect((k.dom.window.document.querySelector('[aria-label="Monday opening time"]') as HTMLSelectElement).value).toBe('11:00')
  })
  it('a refusal is said and the roster is left as it was', async () => {
    const real = server(), k = await start(`export { TradingHoursEditor } from '@/components/settings/TradingHoursEditor'`, c => (c.method === 'PUT' ? { status: 403, body: { error: 'Only the business owner can change trading hours.' } } : real(c)))
    await k.open(k.React.createElement(k.X.TradingHoursEditor), k.React.createElement(RosterHours(k)))
    await k.set(k.dom.window.document.querySelector('[aria-label="Monday opening time"]'), '10:00'); await k.press('Save trading hours')
    expect(k.text()).toContain('Only the business owner can change trading hours.'); expect(k.text()).not.toContain('hours saved'); expect(k.text()).toContain('Roster opens 07:00')
  })
})

describe('approve does what it says, everywhere the same thing is shown', () => {
  const item = (id: string, title: string) => ({ key: id, queue: 'idea', ids: [id], title, detail: null, amount_cents: 1200, needs_stepup: false, on_yes: 'Marks it done.', urgent: false, created_at: '2026-12-24T00:00:00Z' })
  /** One table behind three screens, as in the real database. `keep: false` is a server that says yes and keeps nothing. */
  const server = (o: { keep?: boolean; refuse?: number } = {}) => {
    const rows = [{ id: 'a1', title: 'Order milk', status: 'pending' }, { id: 'a2', title: 'Call Sam', status: 'pending' }]
    const waiting = () => rows.filter(r => r.status === 'pending')
    return (c: Call): Answer => {
      if (c.method === 'PATCH' && c.url.startsWith('/api/aria/actions/')) {
        if (o.refuse) return { status: o.refuse, body: { error: 'x' } }
        if (o.keep !== false) rows.find(r => c.url.endsWith(r.id))!.status = (c.body as { status: string }).status
        return { body: { ok: true } }
      }
      if (c.url === '/api/aria/approvals') { const w = waiting(); return { body: { business_id: A, items: w.map(r => item(r.id, r.title)), total: w.length, older: 0, amount_cents: 1200 * w.length, without_amount: 0 } } }
      if (c.url.startsWith('/api/aria/actions?')) return { body: { actions: rows.map(r => ({ ...r, category: 'stock', recommendation: 'Do it', priority: 'high' })) } }
      if (c.url.startsWith('/api/aria/badge-counts')) return { body: { intelligence: waiting().length } }
      return { body: {} }
    }
  }
  const IMPORTS = `export { default as ApprovalsList } from '@/components/aria/ApprovalsList'\nexport { AIActionStrip } from '@/components/dashboard/ProWidgets'`
  const Count = (k: S) => function C() { return k.React.createElement('p', null, 'count ' + (k.X.useRead(`/api/aria/badge-counts?business_id=${A}`).data?.intelligence ?? '…')) }
  const all = (k: S) => [k.React.createElement(k.X.ApprovalsList, { key: 1 }), k.React.createElement(k.X.AIActionStrip, { key: 2, businessId: A }), k.React.createElement(Count(k), { key: 3 })]

  it('gone from the list, from the dashboard strip and from the menu count, at once', async () => {
    const k = await start(IMPORTS, server()); await k.open(...all(k))
    expect(k.text()).toContain('2 waiting'); expect(k.text()).toContain('count 2'); expect(k.text().match(/Order milk/g)).toHaveLength(2)
    await k.press('Approve')
    expect(k.text()).toContain('1 waiting'); expect(k.text()).toContain('count 1'); expect(k.text()).not.toContain('Order milk'); expect(k.text()).toContain('$12.00 across 1')
    expect(k.calls.filter(c => c.method === 'PATCH')).toHaveLength(1)
  })
  it('a server that says yes and keeps nothing is not believed: it is still waiting, on screen', async () => {
    const k = await start(IMPORTS, server({ keep: false })); await k.open(...all(k))
    await k.press('Approve'); expect(k.text()).toContain('2 waiting'); expect(k.text()).toContain('Order milk')
  })
  it('raised twice: one yes answers one, the line stays and says why, and the second yes clears it', async () => {
    let ids = ['d2', 'd1']
    const k = await start(IMPORTS, c => {
      if (c.url === '/api/owner/decisions') { ids = ids.filter(i => i !== (c.body as { id: string }).id); return { body: { ok: true } } }
      return { body: c.url === '/api/aria/approvals' ? { business_id: A, items: ids.length ? [{ ...item('k', 'Text the regulars'), queue: 'decision', ids }] : [], total: ids.length ? 1 : 0, older: 0, amount_cents: 1200, without_amount: 0 } : {} }
    })
    await k.open(k.React.createElement(k.X.ApprovalsList)); await k.press('Approve')
    expect(k.text()).toContain('Approved. Aria had raised the same thing 1 more time, and that one is still waiting.'); expect(k.text()).toContain('Text the regulars')
    await k.press('Approve'); expect(k.text()).toContain('Nothing is waiting on you.'); expect(k.text()).not.toContain('Text the regulars')
  })
  it('a refusal is said beside the button, and it stays', async () => {
    const k = await start(IMPORTS, server({ refuse: 500 })); await k.open(...all(k))
    await k.press('Approve'); expect(k.text()).toContain('That wasn’t saved. Try again.'); expect(k.text()).toContain('2 waiting')
  })
  it('the older queue on the dashboard: approved is gone, and comes back if it was not kept', async () => {
    for (const keep of [true, false]) {
      let rows = [{ id: 'p1', agent_name: 'message_agent', action_type: 'send', action_input: { customer_count: 3, intent: 'win back' }, action_output: {}, risk_level: 'high', created_at: '2026-12-24T00:00:00Z' }]
      const k = await start(`export { PendingActionsCard } from '@/components/dashboard/PendingActionsCard'`, c => { if (c.method === 'POST') { if (keep) rows = []; return { body: { ok: true } } } return { body: { actions: rows } } })
      await k.open(k.React.createElement(k.X.PendingActionsCard, { businessId: A })); expect(k.text()).toContain('Send messages to 3 customers')
      await k.press('Approve'); expect(k.text().includes('Send messages to 3 customers')).toBe(!keep)
      await s!.close()
    }
    s = null
  })
  it('approved, then could not be carried out: it says so and is not left looking undecided', async () => {
    let rows = [{ id: 'p1', agent_name: 'message_agent', action_type: 'send', action_input: { customer_count: 3, intent: '' }, action_output: {}, risk_level: 'high', created_at: '2026-12-24T00:00:00Z' }]
    const k = await start(`export { PendingActionsCard } from '@/components/dashboard/PendingActionsCard'`, c => { if (c.method === 'POST') { rows = []; return { status: 502, body: { error: 'The messages could not be sent' } } } return { body: { actions: rows } } })
    const said: string[] = []; k.dom.window.addEventListener('api-error', e => said.push((e as CustomEvent).detail.message))
    await k.open(k.React.createElement(k.X.PendingActionsCard, { businessId: A })); await k.press('Approve')
    expect(said[0]).toContain('The messages could not be sent'); expect(k.text()).not.toContain('Send messages')
  })
  it('Aria Brain: an approved idea stays with what happens next, and is no longer counted', async () => {
    let rows = [{ id: 'i1', category: 'stock', priority: 'high', title: 'Cut the bread order', description: 'd', estimated_impact: '', status: 'pending', created_at: '2026-12-24T00:00:00Z' }]
    const k = await start(`export { default as Brain } from '@/components/aria/AriaBrainPanel'`, c => { if (c.method === 'POST') { rows = []; return { body: { ok: true } } } return { body: { insights: rows } } })
    await k.open(k.React.createElement(k.X.Brain)); await k.press(/🧠/); expect(k.text()).toContain('1 pending insight')
    await k.press(/Approve/); expect(k.text()).toContain('0 pending insights'); expect(k.text()).toContain('Cut the bread order')
  })
})

describe('nothing goes back to what it was', () => {
  it('a feature switch that was refused goes back at once and says why; one that was kept stays, also after coming back', async () => {
    for (const refuse of [true, false]) {
      let on = true
      const k = await start(`export { default as Settings } from '@/app/dashboard/settings/page'`, c => {
        if (c.url === '/api/settings/features') { if (c.method === 'POST') { if (refuse) return { status: 403, body: { error: 'Only the owner can change this.' } }; on = (c.body as { choices: Record<string, boolean> }).choices.nav_bookings; return { body: { ok: true } } } return { body: { features: [{ key: 'nav_bookings', label: 'Bookings', description: 'd', enabled: on }] } } }
        if (c.url === '/api/settings/business') return { body: { business: { id: A, name: 'Sip', industry: 'cafe' } } }
        return { body: {} }
      })
      const said: string[] = []; k.dom.window.addEventListener('api-error', e => said.push((e as CustomEvent).detail.message))
      const w = walk(k, { settings: () => k.React.createElement(k.X.Settings), away: () => k.React.createElement('p', null, 'away') })
      const knob = () => (([...k.dom.window.document.querySelectorAll('button')].find(b => b.style.width === '44px' && b.style.height === '24px')!.firstChild as HTMLElement).style.left)
      await k.open(w.el); await k.press('Features'); expect(knob()).toBe('23px')
      await k.run(() => [...k.dom.window.document.querySelectorAll('button')].find(b => b.style.width === '44px' && b.style.height === '24px')!.click())
      expect(knob()).toBe(refuse ? '23px' : '3px'); expect(said.length).toBe(refuse ? 1 : 0)
      await w.to('away'); await w.to('settings'); await k.press('Features'); expect(knob()).toBe(refuse ? '23px' : '3px')
      await s!.close()
    }
    s = null
  })
  it('business details: "Saved" only when it was, the new name is everywhere, and an old answer never overwrites it', async () => {
    let name = 'Sip', refuse = false
    const k = await start(`export { default as Settings } from '@/app/dashboard/settings/page'`, c => {
      if (c.url === '/api/settings/business') { if (c.method === 'PATCH') { if (refuse) return { status: 400, body: { error: 'Name is too long' } }; name = (c.body as { name: string }).name; s!.kit.businesses[0].name = name; return { body: { ok: true } } } return { body: { business: { id: A, name, industry: 'cafe' } } } }
      return { body: {} }
    })
    const Frame = () => k.React.createElement('header', null, 'Menu: ' + k.X.useBusinessContext().business?.name)
    const w = walk(k, { settings: () => k.React.createElement(k.X.Settings), away: () => k.React.createElement('p', null, 'away') })
    await k.open(k.React.createElement(Frame), w.el)
    const box = () => k.dom.window.document.querySelector('input[placeholder="Your business name"]') as HTMLInputElement
    await k.set(box(), 'Sip on Sydney Rd'); await k.press('Save changes')
    expect(k.text()).toContain('✓ Saved'); expect(k.text()).toContain('Menu: Sip on Sydney Rd')
    await w.to('away'); await w.to('settings'); expect(box().value).toBe('Sip on Sydney Rd')
    // Changed on another phone: the kept answer is shown for a moment, and the new one takes its place, so Save cannot put the old name back.
    await w.to('away'); name = 'Changed elsewhere'; await k.run(() => k.X.saveFetch('/api/other', { method: 'POST', body: '{}' })); await w.to('settings'); expect(box().value).toBe('Changed elsewhere')
    refuse = true; await k.set(box(), 'x'.repeat(300)); await k.press('Save changes'); expect(k.text()).not.toContain('✓ Saved'); expect(box().value).toHaveLength(300)
  })
  it('the theme: opening a page never writes it, choosing does, and it is there after leaving', async () => {
    const k = await start(`export { ThemeProvider, ThemeToggle } from '@/components/ThemeProvider'`, () => ({ body: {} })), wrote = vi.spyOn(k.dom.window.Storage.prototype, 'setItem')
    const w = walk(k, { page: () => k.React.createElement(k.X.ThemeProvider, null, k.React.createElement(k.X.ThemeToggle)), away: () => k.React.createElement('p', null, 'away') })
    const theme = () => k.dom.window.document.documentElement.getAttribute('data-theme')
    await k.open(w.el); expect(wrote.mock.calls.filter(c => c[0] === 'aria-theme')).toEqual([])
    await k.press(/Light/); expect(theme()).toBe('light'); expect(k.dom.window.localStorage.getItem('aria-theme')).toBe('light')
    await w.to('away'); await w.to('page'); expect(theme()).toBe('light')
    expect(wrote.mock.calls.filter(c => c[0] === 'aria-theme').map(c => c[1])).toEqual(['light'])
  })
})

describe('the roster page', () => {
  const shift = (name: string, day: string) => ({ id: name + day, staff_member_id: name, staff_name: name, start_time: day + 'T09:00:00', end_time: day + 'T13:00:00', break_minutes: 0, role: 'Barista', hours: 4, cost_cents: 0, status: 'scheduled' })
  it('follows a change made elsewhere, but never over a week being edited', async () => {
    const { venueMonday, shiftWeek } = await import('@/lib/staff/schedule-week'), mon = venueMonday('Australia/Melbourne'), last = shiftWeek(mon, -1)
    let week = [shift('Ana Bell', mon)]
    const k = await start(`export { default as Roster } from '@/app/dashboard/staff/roster/page'`, c => {
      if (c.url.startsWith('/api/staff/roster?week_start=' + mon)) return { body: { shifts: week } }
      if (c.url.startsWith('/api/staff/roster?week_start=' + last)) return { body: { shifts: [shift('Sam Lee', last)] } }
      if (c.url.startsWith('/api/staff/members')) return { body: { members: ['Ana Bell', 'Sam Lee', 'Jo Tran'].map(n => ({ id: n, first_name: n.split(' ')[0], last_name: n.split(' ')[1], position: 'Barista', color: '#fff', employment_type: 'casual' })) } }
      if (/dayline|price|check|outlook/.test(c.url)) return { status: 403, body: { error: 'no' } }
      return { body: {} }
    })
    await k.open(k.React.createElement(k.X.Roster))
    // TEAM-7 — the count on the status button. The first "N shifts" in the page's words is, after a copy, the message that says it was copied, which stays whatever happens to the week.
    const count = () => k.dom.window.document.querySelector('[data-testid="roster-status-button"]')?.getAttribute('data-count')
    expect(count()).toBe('1')
    week = [shift('Ana Bell', mon), shift('Jo Tran', mon), shift('Sam Lee', mon)]
    await k.run(() => k.X.saveFetch('/api/other', { method: 'POST', body: '{}' })); expect(count()).toBe('3')
    // TEAM-7 — Copy last week moved off the long button row: on a phone, which is what this is, it is behind the dots. What it does is the same, and that is what is checked.
    await k.run(() => (k.dom.window.document.querySelector('[aria-label="More for this week"]') as HTMLElement).click()); await k.press(/Copy last week, and templates/)
    await k.press(/Copy last week/); expect(count()).toBe('1')      // on screen, not saved
    await k.run(() => k.X.saveFetch('/api/other', { method: 'POST', body: '{}' })); expect(count()).toBe('1')
  })
})

describe('orders and stock', () => {
  it('an order: typed quantities survive another save; approved moves by itself; refused stays to be decided', async () => {
    let refuse = true, status = 'pending_approval'
    const draft = () => ({ id: 'd1', status, draft_type: 'weekly', items: [{ product_id: 'p1', product_name: 'Milk', barcode: null, sku: 'M', category: 'Dairy', current_stock: 1, days_of_stock: 1, daily_velocity: 2, suggested_qty: 5, manual_qty: null, unit_cost_cents: 200, total_cost_cents: 1000, reason: 'low', weather_uplift: null }], total_cost_cents: 1400, aria_reasoning: 'r', week_starting: '2026-12-21', created_at: '2026-12-21T00:00:00Z', approved_at: null })
    const k = await start(`export { default as Orders } from '@/app/dashboard/orders/page'`, c => {
      if (c.url === '/api/aria/weekly-order/approve') { if (refuse) return { status: 403, body: { error: 'Not allowed' } }; status = 'approved'; return { body: { draft: draft() } } }
      return { body: c.url.startsWith('/api/aria/weekly-order') ? { drafts: [draft()] } : {} }
    })
    await k.open(k.React.createElement(k.X.Orders)); expect(k.asked('/api/pos/products')).toBe(0)
    const qty = () => k.dom.window.document.querySelector('td input[type=number]') as HTMLInputElement
    await k.set(qty(), '7'); await k.run(() => k.X.saveFetch('/api/other', { method: 'POST', body: '{}' }))
    expect(qty().value).toBe('7'); expect(k.text()).toContain('Approve Order — A$14.00')
    await k.press(/Approve Order/); expect(k.text()).toContain('Approve Order — A$14.00')   // refused: still his to decide, with his numbers
    refuse = false; await k.press(/Approve Order/); expect(k.text()).toContain('Order approved'); expect(k.text()).not.toContain('Approve Order')
    expect((k.calls.filter(c => c.url.endsWith('/approve')).at(-1)!.body as { items: Array<{ manual_qty: number }> }).items[0].manual_qty).toBe(7)
  })
  it('a stock adjustment moves the value and the on-hand figure too', async () => {
    let units = 10
    const k = await start(`export { default as Stock } from '@/app/dashboard/inventory/page'`, c => {
      if (c.url === '/api/pos/inventory' && c.method === 'PATCH') { units += (c.body as { adjustment: number }).adjustment; return { body: { ok: true } } }
      if (c.url === '/api/pos/products') return { body: { products: [{ id: 'p1', name: 'Milk', sku: 'M', stock_quantity: 10, cost_price: 2, price: 4, low_stock_threshold: 1, track_stock: true }] } }
      if (c.url === '/api/pos/inventory/cost') return { body: { stock_value: { at_cost: units * 2, products: [{ id: 'p1', name: 'Milk', units, unit_cost: 2, value: units * 2 }] } } }
      if (c.url === '/api/pos/outlets') return { body: { outlets: [{ id: 'o1', is_default: true }] } }
      return { status: 404, body: { error: 'x' } }
    })
    await k.run(() => k.dom.window.history.replaceState(null, '', '/dashboard/inventory?tab=adjust'))
    await k.open(k.React.createElement(k.X.Stock)); expect(k.text()).toContain('A$20')
    await k.set(k.dom.window.document.querySelector('select'), 'p1'); await k.set(k.dom.window.document.querySelector('input[type=number]'), '5')
    const go = [...k.dom.window.document.querySelectorAll('button')].filter(b => /adjust|apply|save/i.test(b.textContent ?? '')).at(-1)!
    await k.run(() => go.click()); expect(k.text()).toContain('✓ Adjusted'); expect(k.text()).toContain('A$30')
  })
})

describe('the paid morning summary', () => {
  // Found in the browser pass: this route answers 200 with an `error` beside its figures when no AI is connected. Read as a
  // failure, it was asked for again, freshly, every 3 seconds for as long as the page was open.
  const brain = (k: S) => k.calls.filter(c => c.url === '/api/aria/business-brain')
  it('an answer with an error beside the figures is an answer: asked once', async () => {
    const k = await start(`export { MorningCommandCentre } from '@/components/dashboard/MorningCommandCentre'`, () => ({ body: { summary: 'Three things today', recommendations: [], error: 'AI is not connected' } }))
    await k.open(k.React.createElement(k.X.MorningCommandCentre)); await k.settle(3300)
    expect(brain(k)).toHaveLength(1); expect(k.text()).toContain('Three things today')
  })
  it('a real failure is asked again once, not for ever', async () => {
    const k = await start(`export { MorningCommandCentre } from '@/components/dashboard/MorningCommandCentre'`, () => ({ status: 500, body: { error: 'x' } }))
    await k.open(k.React.createElement(k.X.MorningCommandCentre)); await k.settle(3300); await k.settle(3300)
    expect(brain(k)).toHaveLength(2)
  })
})

describe('one question, one request', () => {
  it('the menu drawn twice (desktop and the phone drawer) asks for each thing once', async () => {
    const k = await start(`export { Sidebar } from '@/components/dashboard/Sidebar'`, () => ({ body: {} }))
    await k.open(k.React.createElement(k.X.Sidebar, { key: 1 }), k.React.createElement(k.X.Sidebar, { key: 2 }))
    for (const u of ['badge-counts', 'business-health-quick', 'inbox?filter=unread', 'features/disabled']) expect(k.asked(u), u).toBe(1)
  })
  // TEAM-7 — the ON SHIFT strip became "Who is in now", which has its own address: after a clock-in it must read again by itself.
  it('clocking in: the clock box and who is in ask once each, and both show it at once', async () => {
    const on: Array<{ id: string; staff_name: string; clock_in: string; clock_out: null; total_minutes: null; approved: false; status: string }> = []
    const k = await start(`export { default as Staff } from '@/app/dashboard/staff/page'`, c => {
      if (c.url === '/api/pos/timesheets' && c.method === 'POST') { on.push({ id: 't1', staff_name: 'Sam Lee', clock_in: new Date().toISOString(), clock_out: null, total_minutes: null, approved: false, status: 'open' }); return { body: { ok: true } } }
      if (c.url.startsWith('/api/pos/timesheets')) return { body: { sessions: on } }
      if (c.url.startsWith('/api/staff/members')) return { body: { members: [{ id: 'm1', first_name: 'Sam', last_name: 'Lee', status: 'active' }] } }
      if (c.url.startsWith('/api/staff/attention')) return { status: 500, body: { error: 'x' } }
      if (c.url === '/api/staff/whos-in') return { body: { at: '10:00', today: '2026-12-26', areas: [], phones: {}, draft: false, drafted: [], others: [], unlinked: [], rows: [{ id: 'm1', name: 'Sam Lee', first: 'Sam', area: null, late_minutes: null, shift: null, today: [], ...(on.length ? { state: 'in', group: 'in', words: 'In 10 am, no shift', on: { since: '2026-12-26T10:00', minutes: 0 } } : { state: 'not-today', group: 'off', words: 'Not on today', on: null }) }] } }
      return { body: {} }
    })
    await k.open(k.React.createElement(k.X.Staff)); expect(k.text()).toContain('Nobody is clocked in')
    const day = k.calls.filter(c => c.method === 'GET' && c.url.startsWith('/api/pos/timesheets')).map(c => c.url)
    expect(new Set(day).size).toBe(day.length)   // no address asked for twice while opening
    await k.set(k.dom.window.document.querySelector('[aria-label="Who is clocking in"]'), 'Sam Lee'); await k.press('Clock in')
    expect(k.text()).not.toContain('Nobody is clocked in'); expect(k.text()).toContain('In 10 am'); expect(k.text()).toContain('CLOCKED IN')
  })
})
