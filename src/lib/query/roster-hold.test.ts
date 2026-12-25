// TEAM-7 round 3 — press and hold on a phone opens the menu, never the panel, on the day list and the week grid. The real components, in jsdom.
// The press is timed by its own events: each case is run with the page keeping up, and with it too busy for any timer to have had its turn.
import { afterEach, describe, expect, it } from 'vitest'
import { HOLD_MS, holdPress, SLIP } from '@/lib/staff/hold'
import { screens } from './screen-test-kit'

type Kit = Awaited<ReturnType<typeof screens>>
let k: Kit | null = null
afterEach(async () => { await k?.close(); k = null })
const DAY = '2027-02-15', shift = { id: 's1', staff_member_id: 'ana', staff_name: 'Ana Bell', staff_color: '#000', outlet_id: null, area_id: null, area_name: null, role: null, start_time: DAY + 'T09:00:00', end_time: DAY + 'T15:00:00', break_minutes: 30, hours: 5.5, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' }
const data = { week: DAY, today: DAY, timezone: 'Australia/Melbourne', owner: true, pay: true, people: [{ id: 'ana', name: 'Ana Bell', first: 'Ana', job: 'Barista', color: null, agreed: 20, type: 'casual', wants: null }], away: [], open: [], needs: [], check: { near: [], leave: [], unavailable: [], rest_hours: 12, max_week_hours: null, shortest_hours: null } }
const days = Array.from({ length: 7 }, (_, i) => `2027-02-${15 + i}`)
async function draw(which: 'PhoneDay' | 'WeekGrid', o: { locked?: boolean; open?: number } = {}) {
  k = await screens(`export { default as PhoneDay } from '@/components/staff/PhoneDay'\nexport { default as WeekGrid } from '@/components/staff/WeekGrid'\nexport { default as GridMenu } from '@/components/staff/GridMenu'\nexport { scheduleRows, EVERYONE, VIEW } from '@/lib/staff/schedule-rows'`, () => ({ body: {} }))
  const X = k.X as Record<string, any>, did: string[] = [], shifts = [{ ...shift, locked: o.locked === true }], none = () => undefined, w = k.dom.window as unknown as Window & typeof globalThis
  const rows = [{ key: 'ana', p: data.people[0], area: null, heading: null, hours: 5.5, diff: null, bad: 0, count: 1, cells: { hours: '5.5 h', agreed: '20 h agreed', diff: '', area: '', job: '', phone: '', cost: '' } }]
  const many = Array.from({ length: o.open ?? 0 }, (_, i) => ({ id: 'o' + i, start: `${DAY}T${String(7 + i).padStart(2, '0')}:00:00`, end: `${DAY}T${10 + i}:00:00`, role: null, asked: i === 5 ? 2 : 0 })), menu = { open: (_: boolean) => undefined as void }
  const both = { data: { ...data, open: many }, days, rows, shifts, breaches: [], look: 'board', areas: [], editing: null, onDay: none, onCover: null, onEmpty: none, onPerson: none, onOpen: none, onShift: () => did.push('panel'), onMenu: () => { did.push('menu'); menu.open(true) } }
  ;(w as any).CSS ??= { escape: (s: string) => s }; (globalThis as any).CSS ??= (w as any).CSS; w.document.elementsFromPoint = () => []
  // The menu is drawn where Schedule draws it: over the page, under the finger. Its first item opens the panel.
  const Page = () => { const [on, setOn] = k!.React.useState(false); menu.open = setOn; return k!.React.createElement(k!.React.Fragment, null, k!.React.createElement(X[which] as React.FC<object>, props), on && k!.React.createElement(X.GridMenu, { kind: 'shift', title: 'Ana', x: 100, y: 100, onClose: () => setOn(false), items: [{ id: 'edit', label: 'Edit', run: () => did.push('panel') }] })) }
  const props = (which === 'PhoneDay' ? { ...both, day: DAY } : { ...both, view: X.VIEW, cols: [], onSort: none, roomy: false, usual: null, brush: null, picked: new Set(), focus: null, onTick: none, onTickAll: none, onPeek: none, onAddOpen: null, onMove: () => did.push('moved'), onPlace: none, onBrush: none, onUsual: none, onOpenDay: (d: string) => did.push('day ' + d) })
  await k.open(k.React.createElement(Page))
  const at = w.document.querySelector('[data-testid="shift-chip"][data-staff-id="ana"] button') as HTMLElement
  const send = (type: string, when: number, x = 100, to: Element = at) => { const e = new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 100 }); for (const [n, v] of Object.entries({ timeStamp: when, pointerId: 7, pointerType: 'touch' })) Object.defineProperty(e, n, { value: v }); to.dispatchEvent(e) }, find = (q: string) => w.document.querySelector(q) as HTMLElement | null
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
  return { did, send, wait, run: k.run, find, all: (q: string) => [...w.document.querySelectorAll(q)] as HTMLElement[] }
}
describe.each(['PhoneDay', 'WeekGrid'] as const)('%s', which => {
  it.each([['the page keeps up', 560], ['the page is too busy for a timer', 0]])('held for more than half a second: the menu once, and never the panel (%s)', async (_n, real) => {
    const s = await draw(which)
    await s.run(async () => { s.send('pointerdown', 1000); await s.wait(real); s.send('pointerup', 1600); await s.wait(30); s.send('click', 1602) })
    expect(s.did).toEqual(['menu'])
  })
  it('a locked shift too', async () => { const s = await draw(which, { locked: true }); await s.run(async () => { s.send('pointerdown', 1000); s.send('pointerup', 1600); await s.wait(30); s.send('click', 1602) }); expect(s.did).toEqual(['menu']) })
  it('a tap opens the panel, and so does the next tap after a hold', async () => {
    const s = await draw(which); await s.run(async () => { s.send('pointerdown', 1000); s.send('pointerup', 1080); await s.wait(5); s.send('click', 1081) }); expect(s.did).toEqual(['panel'])
    await s.run(async () => { s.send('pointerdown', 3000); s.send('pointerup', 3700); await s.wait(5); s.send('click', 3701); s.send('pointerdown', 5000); s.send('pointerup', 5080); await s.wait(5); s.send('click', 5081) }); expect(s.did).toEqual(['panel', 'menu', 'panel'])
  })
  it('the click after a hold lands on the menu, drawn under the finger: it does not press Edit, however late it comes, and the next tap does', async () => {
    const s = await draw(which), item = () => s.find('[data-action=edit]')
    await s.run(async () => { s.send('pointerdown', 1000); await s.wait(560); s.send('pointerup', 1600) }); expect(item()).not.toBeNull()
    await s.run(async () => { await s.wait(300); s.send('click', 1900, 100, item()!) }); expect(s.did).toEqual(['menu']); expect(item()).not.toBeNull()
    await s.run(async () => { s.send('pointerdown', 4000, 100, item()!); s.send('pointerup', 4060, 100, item()!); s.send('click', 4061, 100, item()!) }); expect(s.did).toEqual(['menu', 'panel']); expect(item()).toBeNull()
  })
  if (which === 'PhoneDay') it('the phone’s own long press, a moment after ours, does not shut the menu again', async () => {
    const s = await draw(which); await s.run(async () => { s.send('pointerdown', 1000); await s.wait(480) }); await s.run(async () => { s.send('contextmenu', 1500, 100, s.find('[role=menu]')!.previousElementSibling!) }); expect(s.find('[data-action=edit]')).not.toBeNull(); expect(s.did).toEqual(['menu'])
  })
  it('a finger that slides is scrolling: neither', async () => { const s = await draw(which); await s.run(async () => { s.send('pointerdown', 1000); s.send('pointermove', 1050, 100 + SLIP + 20); s.send('pointerup', 1700, 140) }); expect(s.did).toEqual([]) })
})
describe('a day with more open shifts than fit', () => {
  it('shows what can be read and "+N" for the rest, one line high, those somebody asked for first; the button opens the day', async () => {
    const s = await draw('WeekGrid', { open: 10 }), row = s.find('[data-testid=roster-open-row]')!, chips = s.all('[data-testid=roster-open-row] [data-testid=shift-chip]'), more = s.find('[data-testid=roster-open-more]')!
    expect(row.textContent).toContain('Open shifts10'); expect(chips.length).toBeGreaterThan(0); expect(chips.length + Number(more.dataset.count)).toBe(10); expect(more.textContent).toBe('+' + more.dataset.count); expect(chips[0].dataset.shiftId).toBe('o5'); expect(row.style.height).toBe('26px')
    await s.run(async () => { s.send('click', 1, 1, more) }); expect(s.did).toEqual(['day ' + DAY])
  })
  it('one or two that fit are all there, with no "+N"', async () => { const s = await draw('WeekGrid', { open: 2 }); expect(s.all('[data-testid=roster-open-row] [data-testid=shift-chip]')).toHaveLength(2); expect(s.find('[data-testid=roster-open-more]')).toBeNull() })
})
describe('holdPress', () => {
  const at = (type: string, timeStamp: number, x = 0) => { const e = new Event(type, { cancelable: true }); Object.defineProperty(e, 'timeStamp', { value: timeStamp }); return Object.assign(e, { clientX: x, clientY: 0 }) }
  const start = () => { const w = new EventTarget(), n = { fired: 0 }; holdPress({ x: 0, y: 0, at: 1000 }, () => { n.fired++ }, w as never); return { w, n } }
  it('the phone’s own long press counts, once, and its own menu does not open', () => { const { w, n } = start(), own = at('contextmenu', 1500); w.dispatchEvent(own); w.dispatchEvent(at('pointerup', 1900)); expect(n.fired).toBe(1); expect(own.defaultPrevented).toBe(true) })
  it('a press the phone takes over for scrolling is called off', () => { const { w, n } = start(); w.dispatchEvent(at('pointercancel', 1100)); w.dispatchEvent(at('pointerup', 1000 + HOLD_MS + 500)); expect(n.fired).toBe(0) })
  it('called off by the phone after it was long enough is a hold', () => { const { w, n } = start(); w.dispatchEvent(at('pointercancel', 1000 + HOLD_MS + 40)); expect(n.fired).toBe(1) })
  it('a small wobble is still a hold', () => { const { w, n } = start(); w.dispatchEvent(at('pointermove', 1200, SLIP - 1)); w.dispatchEvent(at('pointerup', 1000 + HOLD_MS)); expect(n.fired).toBe(1) })
})
