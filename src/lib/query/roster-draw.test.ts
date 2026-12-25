// TEAM-7 — what the week draws as it opens. All 35 rows were drawn five times over, because the lists of days and columns were made again each time, and the
// drawer's cards were drawn, out of sight, before the week was on screen. Counted on the real components, in jsdom: the time itself is a browser's to say.
import { afterEach, describe, expect, it } from 'vitest'
import { hourCells, onIn } from '@/lib/staff/dayline'
import { screens } from './screen-test-kit'

type Kit = Awaited<ReturnType<typeof screens>>
let k: Kit | null = null
afterEach(async () => { await k?.close(); k = null })
const DAY = '2027-02-15', week = () => Array.from({ length: 7 }, (_, i) => `2027-02-${15 + i}`)

describe('the week grid', () => {
  it('draws each row once as it opens, and none again for a new list of the same days, columns and people', async () => {
    k = await screens(`export { default as WeekGrid } from '@/components/staff/WeekGrid'\nexport { VIEW } from '@/lib/staff/schedule-rows'`, () => ({ body: {} }))
    const X = k.X as Record<string, any>, R = k.React, none = () => undefined; let drawn = 0, again: (n: number) => void = none
    const people = Array.from({ length: 12 }, (_, i) => ({ id: 'p' + i, get name() { drawn++; return 'Person ' + i }, first: 'P', job: 'Crew', color: null, agreed: 20, type: 'casual', wants: null, they_said: null, elsewhere_hours: 0 }))
    const data = { week: DAY, today: DAY, timezone: '', owner: true, pay: true, people, away: [], open: [], needs: [], check: { near: [], leave: [], unavailable: [], rest_hours: 12, max_week_hours: null, shortest_hours: null } }, rows = () => people.map(p => ({ key: p.id, p, area: null, heading: null, hours: 5, diff: null, bad: 0, count: 1, areas: '', cells: { hours: '5 h', agreed: '', diff: '', area: '', job: '', phone: '', cost: '' } }))
    const shifts = people.map((p, i) => ({ id: 's' + i, staff_member_id: p.id, staff_name: 'x', staff_color: '#000', outlet_id: null, area_id: null, area_name: null, role: null, start_time: DAY + 'T09:00:00', end_time: DAY + 'T14:00:00', break_minutes: 0, hours: 5, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })), breaches: unknown[] = [], areas: unknown[] = [], picked = new Set<string>()
    const Page = () => { const [n, set] = R.useState(0); again = set; return R.createElement(X.WeekGrid, { key: 'w', 'data-n': n, data, days: week(), rows: rows(), view: X.VIEW, cols: ['hours', 'agreed'], onSort: none, shifts, breaches, editing: null, roomy: false, look: 'board', areas, usual: null, brush: null, picked, focus: n === 3 ? 'p3' : null, onTick: none, onTickAll: none, onShift: none, onCover: none, onEmpty: none, onPerson: none, onPeek: none, onDay: none, onOpen: none, onOpenDay: none, onAddOpen: null, onMove: none, onPlace: none, onBrush: none, onUsual: none, onMenu: none }) }
    await k.open(R.createElement(Page)); const first = drawn; expect(k.dom.window.document.querySelectorAll('[data-testid=roster-person-row]')).toHaveLength(12)
    await k.run(() => again(1)); await k.run(() => again(2)); expect(drawn).toBe(first)
    // One person ringed draws one row. That is what a draw reads, so the first draw was twelve of them and no more.
    await k.run(() => again(3)); const one = drawn - first; expect(one).toBeGreaterThan(0); expect(first).toBe(12 * one)
  })
})
describe('the strip’s drawer', () => {
  it('its cards come after the week is on screen, by themselves, and at once when one is asked for', async () => {
    k = await screens(`export { default as RosterStrip } from '@/components/staff/RosterStrip'`, () => ({ body: {} }))
    const R = k.React, X = k.X as Record<string, any>, order: string[] = [], Card = () => { order.push('card'); return R.createElement('p', null, 'the card') }, Week = () => { R.useLayoutEffect(() => { order.push('week on screen') }, []); return null }
    const strip = (ask: unknown) => R.createElement(R.Fragment, null, R.createElement(X.RosterStrip, { look: 'board', inline: false, counts: null, only: null, onOnly: () => undefined, hours: 1, wages: null, tabs: [{ id: 'bad', label: 'Problems', body: R.createElement(Card) }], ask }), R.createElement(Week))
    await k.open(strip(null)); await k.settle(120); expect(order.slice(0, 2)).toEqual(['week on screen', 'card']); expect(k.text()).toContain('the card')
  })
})
describe('people on in an hour', () => {
  // The rule as it was first written, kept here to hold the quicker one to it.
  const ms = (t: string) => Date.parse(t.slice(0, 16) + ':00Z'), slow = (date: string, hour: number, l: any[]) => Math.min(...[0, 1, 2, 3].map(q => new Set(l.filter(s => !s.absent && ms(s.start_time) <= ms(date + 'T00:00') + hour * 3600_000 + q * 900_000 && ms(s.end_time) > ms(date + 'T00:00') + hour * 3600_000 + q * 900_000).map(s => s.staff_member_id)).size))
  it('is the same as before, past midnight, on odd minutes, absent and doubled up', () => {
    const at = (m: number) => new Date(Date.parse(DAY + 'T00:00Z') + m * 60_000).toISOString().slice(0, 19), l = Array.from({ length: 60 }, (_, i) => { const a = -600 + i * 97 % 3900, len = 60 + i * 53 % 560; return { id: String(i), staff_member_id: 'p' + (i % 23), start_time: at(a), end_time: at(a + len), break_minutes: 0, absent: i % 11 === 0 ? { reason: 'x' } : null } }) as any[]
    for (const d of [DAY, '2027-02-16']) { const c = hourCells(d, 0, 24, l, undefined); expect(c.map(x => x.on)).toEqual(Array.from({ length: 24 }, (_, h) => slow(d, h, l))); expect(onIn(d, 13, l)).toBe(slow(d, 13, l)); expect(Math.max(...c.map(x => x.on))).toBeGreaterThan(1) }
    expect(onIn(DAY, 13, [{ ...l[1], start_time: DAY + 'T09:00:00', end_time: DAY + 'T13:45:00' }])).toBe(0)   // gone for the last quarter, so not there for the hour
  })
})
