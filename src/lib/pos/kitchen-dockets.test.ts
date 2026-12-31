// @vitest-environment jsdom
/** M66 — kitchen dockets: the areas of the kitchen screen, each ticket once, and none lost when the printer fails. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ results: [] as Array<{ ok: boolean; error?: string; partly?: boolean }>, printed: [] as string[], printer: true as boolean }))
vi.mock('@/lib/hardware/till-printers', () => ({
  printerFor: () => (h.printer ? { make: 'epson', width: 80 } : null), tillPrinters: () => ({ stations: null, docketsFrom: 0 }),
  printOn: async (_j: string, make: (p: unknown) => Uint8Array) => { const r = h.results.shift() ?? { ok: true }; const t = String.fromCharCode(...make({ make: 'epson', width: 80 })); if (r.ok) h.printed.push(t); return r },
}))
import { createDocketPrinter, planDockets, type ActiveTicket } from './kitchen-dockets'

const at = new Date().toISOString()
const T = (id: string, o: Partial<ActiveTicket> = {}): ActiveTicket => ({ id, sale_id: 's1', station: 'kitchen', fired_at: at, table_label: 'Table 4', quantity: 1, product_name: 'Toast', ...o })
beforeEach(() => { localStorage.clear(); h.results = []; h.printed = []; h.printer = true })

describe('what is on each docket', () => {
  const list = [T('a'), T('b', { station: 'espresso', product_name: 'Latte', modifiers_summary: 'Oat milk\nLarge' }), T('c', { sale_id: 's2', table_label: 'Pickup - Jo' }), T('d', { product_name: null, modifiers_summary: '[CANCEL Toast]', course: 2 })]
  it('one per order and area, options and course with it', () => {
    const p = planDockets(list, {}, { stations: null, from: 0, names: { espresso: 'Espresso Bar' } })
    expect(p.map(x => [x.docket.station, x.docket.label, x.ids])).toEqual([['kitchen', 'Table 4', ['a', 'd']], ['Espresso Bar', 'Table 4', ['b']], ['kitchen', 'Pickup - Jo', ['c']]])
    expect(p[1].docket.items[0]).toMatchObject({ name: 'Latte', options: ['Oat milk', 'Large'] })
  })
  it('only this printer\'s areas, only new ones, only from when it was set up', () => {
    expect(planDockets(list, {}, { stations: ['espresso'], from: 0 }).flatMap(x => x.ids)).toEqual(['b'])
    expect(planDockets(list, { a: 1 }, { stations: null, from: 0 }).flatMap(x => x.ids)).not.toContain('a')
    expect(planDockets(list, {}, { stations: null, from: Date.now() + 1000 })).toEqual([])
  })
})

describe('printing', () => {
  const start = (tickets: ActiveTicket[]) => { const said: Array<string | null> = []; return { said, p: createDocketPrinter({ load: async () => ({ tickets, names: {} }), onState: s => said.push(s.problem) }) } }
  it('each ticket once, also after the page is loaded again', async () => {
    const a = start([T('a')]); await a.p.look(); await a.p.look(); expect(h.printed).toHaveLength(1)
    const b = start([T('a'), T('b')]); await b.p.look(); expect(h.printed).toHaveLength(2); expect(h.printed[1].match(/Toast/g)).toHaveLength(1)
  })
  it('out of paper: said, nothing ticked off, and it prints when there is paper', async () => {
    const x = start([T('p1')]); h.results = [{ ok: false, error: 'It is out of paper.' }]
    await x.p.look(); expect(x.said).toEqual(['It is out of paper.']); expect(h.printed).toHaveLength(0)
    await x.p.look(); expect(h.printed).toHaveLength(1); expect(h.printed[0]).not.toContain('PRINTED AGAIN'); expect(x.said.at(-1)).toBeNull()
  })
  it('stopped half way: the second one says it is a second one', async () => {
    const x = start([T('q1')]); h.results = [{ ok: false, error: 'stuck', partly: true }]
    await x.p.look(); await x.p.look(); expect(h.printed[0]).toContain('PRINTED AGAIN')
  })
  it('no kitchen printer on this till: it does not even look', async () => {
    h.printer = false; const load = vi.fn(async () => null); await createDocketPrinter({ load, onState: () => {} }).look(); expect(load).not.toHaveBeenCalled()
  })
})
