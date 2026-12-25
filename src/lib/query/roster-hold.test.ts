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
async function draw(which: 'PhoneDay' | 'WeekGrid', o: { locked?: boolean } = {}) {
  k = await screens(`export { default as PhoneDay } from '@/components/staff/PhoneDay'\nexport { default as WeekGrid } from '@/components/staff/WeekGrid'\nexport { scheduleRows, EVERYONE, VIEW } from '@/lib/staff/schedule-rows'`, () => ({ body: {} }))
  const X = k.X as Record<string, any>, did: string[] = [], shifts = [{ ...shift, locked: o.locked === true }], none = () => undefined, w = k.dom.window as unknown as Window & typeof globalThis
  const rows = [{ key: 'ana', p: data.people[0], area: null, heading: null, hours: 5.5, diff: null, bad: 0, count: 1, cells: { hours: '5.5 h', agreed: '20 h agreed', diff: '', area: '', job: '', phone: '', cost: '' } }]
  const both = { data, days, rows, shifts, breaches: [], look: 'board', areas: [], editing: null, onDay: none, onCover: null, onEmpty: none, onPerson: none, onOpen: none, onShift: () => did.push('panel'), onMenu: () => did.push('menu') }
  ;(w as any).CSS ??= { escape: (s: string) => s }; (globalThis as any).CSS ??= (w as any).CSS; w.document.elementsFromPoint = () => []
  await k.open(k.React.createElement(X[which], which === 'PhoneDay' ? { ...both, day: DAY } : { ...both, view: X.VIEW, cols: [], onSort: none, roomy: false, usual: null, brush: null, picked: new Set(), focus: null, onTick: none, onTickAll: none, onPeek: none, onAddOpen: null, onMove: () => did.push('moved'), onPlace: none, onBrush: none, onUsual: none }))
  const at = w.document.querySelector('[data-testid="shift-chip"][data-staff-id="ana"] button') as HTMLElement
  const send = (type: string, when: number, x = 100) => { const e = new w.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 100 }); for (const [n, v] of Object.entries({ timeStamp: when, pointerId: 7, pointerType: 'touch' })) Object.defineProperty(e, n, { value: v }); at.dispatchEvent(e) }
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
  return { did, send, wait, run: k.run }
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
  it('a finger that slides is scrolling: neither', async () => { const s = await draw(which); await s.run(async () => { s.send('pointerdown', 1000); s.send('pointermove', 1050, 100 + SLIP + 20); s.send('pointerup', 1700, 140) }); expect(s.did).toEqual([]) })
})
describe('holdPress', () => {
  const at = (type: string, timeStamp: number, x = 0) => { const e = new Event(type, { cancelable: true }); Object.defineProperty(e, 'timeStamp', { value: timeStamp }); return Object.assign(e, { clientX: x, clientY: 0 }) }
  const start = () => { const w = new EventTarget(), n = { fired: 0 }; holdPress({ x: 0, y: 0, at: 1000 }, () => { n.fired++ }, w as never); return { w, n } }
  it('the phone’s own long press counts, once, and its own menu does not open', () => { const { w, n } = start(), own = at('contextmenu', 1500); w.dispatchEvent(own); w.dispatchEvent(at('pointerup', 1900)); expect(n.fired).toBe(1); expect(own.defaultPrevented).toBe(true) })
  it('a press the phone takes over for scrolling is called off', () => { const { w, n } = start(); w.dispatchEvent(at('pointercancel', 1100)); w.dispatchEvent(at('pointerup', 1000 + HOLD_MS + 500)); expect(n.fired).toBe(0) })
  it('a small wobble is still a hold', () => { const { w, n } = start(); w.dispatchEvent(at('pointermove', 1200, SLIP - 1)); w.dispatchEvent(at('pointerup', 1000 + HOLD_MS)); expect(n.fired).toBe(1) })
})
