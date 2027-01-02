import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { crewAt, dayLine, figuresAt, forecast, frame, hills, hourlyBy, justSold, moments, paceOf, raceLine, speedAt, takenBy, whatOf, type Film, type FilmSale, type Places } from './replay'

const sale = (at: number, total = 10, o: Partial<FilmSale> = {}): FilmSale => ({ id: 's' + at + '-' + total, at, from: null, total, what: '', table: null, ...o })
const film = (o: Partial<Film>): Film => ({ date: '2027-01-01', kind: 'past', now: null, from: 420, to: 1020, sales: [], total: 0, refunds: 0, shifts: [], out: [], usual: null, best: null, tables_known: 0, ...o })
const P: Places = { door: { x: 0, z: 0 }, counter: { x: 5, z: 2 }, line: { x: -1, z: 0 }, staff: { x: 6, z: 2 }, along: { x: 0, z: 1 }, table: id => (id === 't1' ? { x: 2, z: 4 } : null) }

describe('ARIA-PHONE-7 — the Time machine plays what happened', () => {
  it('one sale is one figure: at the counter when it was paid, and gone after', () => {
    const f = film({ sales: [sale(600)] }), k = paceOf(f)
    expect(figuresAt(f, 600 - 2 * k, P)).toEqual([])
    const [g] = figuresAt(f, 600, P); expect([g.x, g.z]).toEqual([5, 2]); expect(figuresAt(f, 600, P)).toHaveLength(1)
    expect(figuresAt(f, 600 + 3 * k, P)).toEqual([])
  })
  it('pulled back, the same minute gives the same picture', () => { const f = film({ sales: [sale(600), sale(603), sale(700)] }), a = figuresAt(f, 604, P); figuresAt(f, 900, P); expect(figuresAt(f, 604, P)).toEqual(a) })
  it('somebody sits only where the sale was kept with a table that is still there', () => {
    const f = film({ sales: [sale(600, 10, { table: 't1', from: 560 }), sale(600, 20, { table: 'gone', from: 560 })] })
    const at = figuresAt(f, 575, P); expect(at).toHaveLength(1); expect(at[0]).toMatchObject({ sits: true, x: 2, z: 4 })
  })
  it('takings add up at every minute, to the cent, and never run ahead', () => {
    const f = film({ sales: [sale(500, 0.1), sale(510, 0.2), sale(900, 5)] })
    expect(takenBy(f, 499)).toEqual({ sum: 0, n: 0 }); expect(takenBy(f, 510)).toEqual({ sum: 0.3, n: 2 }); expect(takenBy(f, 2000)).toEqual({ sum: 5.3, n: 3 })
  })
  it('the race compares the same minute, and without another day there is no race', () => {
    const other = { label: 'a usual Friday', by_hour: { '8': 60, '9': 40 }, total: 100 }, f = film({ sales: [sale(500, 100)] })
    expect(hourlyBy(other.by_hour, 8 * 60 + 30)).toBe(30); expect(hourlyBy(other.by_hour, 2000)).toBe(100)
    expect(raceLine(f, other, 510)?.text).toBe('$70 ahead of a usual Friday'); expect(raceLine(f, other, 490)?.text).toBe('$10 behind a usual Friday'); expect(raceLine(f, other, 1000)?.text).toBe('Level with a usual Friday'); expect(raceLine(f, null, 500)).toBeNull()
  })
  it('stops at what really stood out, and at nothing on an empty day', () => {
    const f = film({ sales: [sale(480), sale(600), sale(605), sale(610, 90), sale(800)], out: [{ at: 700, name: 'Croissant' }] }), m = moments(f)
    expect(m.map(x => x.label)).toEqual(['First sale', 'Busiest half hour', 'Biggest sale', 'Quietest spell', 'Ran out']); expect(m[1].say).toBe('3 sales from 10:00 am'); expect(m[3].say).toBe('3 h 10 min')
    expect(moments(film({}))).toEqual([]); expect(moments(film({ kind: 'next', sales: [sale(500, 1, { maybe: true })] }))).toEqual([])
  })
  it('a day that has not happened is drawn from at least three like it, or not at all', () => {
    const d = [{ at: 545, total: 10 }, { at: 550, total: 20 }]
    expect(forecast([d, d])).toBeNull(); expect(forecast([d, d, []])).toBeNull()
    const n = forecast([d, d, [{ at: 541, total: 30 }]])!; expect(n.every(s => s.maybe)).toBe(true); expect(n).toHaveLength(2); expect(n[0].total).toBe(20)
    expect(dayLine(film({ kind: 'next', basis: 1 }))).toMatch(/^Too few/)
  })
  it('staff stand there only while they are on the clock', () => { const f = film({ shifts: [{ name: 'Maya', in: 420, out: 700 }] }); expect(crewAt(f, 500, P)[0].name).toBe('Maya'); expect(crewAt(f, 701, P)).toEqual([]) })
  it('the film is framed by what happened, hurries through nothing, and says what was sold', () => {
    expect(frame([480, 900], null)).toEqual({ from: 450, to: 930 }); expect(frame([], null)).toEqual({ from: 540, to: 1020 }); const f = film({ sales: [sale(480)] }); expect(speedAt(f, 480)).toBe(1); expect(speedAt(f, 900)).toBe(3)
    expect(justSold(f, 485)?.at).toBe(480); expect(justSold(f, 479)).toBeNull(); expect(Math.max(...hills(f))).toBe(1)
    expect(whatOf([{ name: 'Flat white', qty: 2 }, { name: 'Cake', qty: 1 }])).toBe('2 × Flat white, Cake'); expect(whatOf([{ name: 'A', qty: 1 }, { name: 'B', qty: 1 }, { name: 'C', qty: 1 }])).toBe('A and 2 more'); expect(whatOf([{ name: 'A', qty: 1 }, { name: 'A', qty: 1 }])).toBe('2 × A')
  })
  it('only reads', () => expect(readFileSync('src/lib/owner-app/replay-data.ts', 'utf8')).not.toMatch(/\.(insert|update|upsert|delete|rpc)\(/))
})
