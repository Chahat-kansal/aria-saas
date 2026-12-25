import { describe, expect, it } from 'vitest'
import { paidHours } from './dayline'
import type { ShiftEntry } from './roster'
import { usableShifts } from './roster-shape'
import { addPart, breakAt, clickSpan, dragAll, dragBreak, dragEdge, edgesOf, endOf, freeAround, hoursFor, lineOf, newLine, splitAt, spareBreak, stretch, toShift, typedEnd, typedStart, usualBreak, usualLength, usualShifts, type Line } from './shift-line'
/** TEAM-6 — the shift line's geometry. MUTATIONS: docs/aria/RUN-TEAM-6.md. */
const D = '2027-02-01', sh = (a: string, z: string, x: Partial<ShiftEntry> = {}, day = D): ShiftEntry => ({ id: 's', staff_member_id: 'ana', staff_name: 'Ana', staff_color: '', outlet_id: null, area_id: null, area_name: null, role: null, start_time: `${day}T${a}:00`, end_time: `${z <= a ? day.slice(0, 8) + String(Number(day.slice(8)) + 1).padStart(2, '0') : day}T${z}:00`, break_minutes: 0, hours: 0, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled', ...x })
const sound = (l: Line) => { const e = edgesOf(l); for (let i = 1; i < e.length; i++) expect(e[i], JSON.stringify(l)).toBeGreaterThan(e[i - 1]); expect(l.parts[0].kind).toBe('work'); expect(l.parts[l.parts.length - 1].kind).toBe('work'); expect(l.start).toBeGreaterThanOrEqual(0); expect(l.start).toBeLessThan(1440); expect(endOf(l) - l.start).toBeLessThan(1440) }

describe('dragging', () => {
  const l = lineOf(sh('09:00', '15:00', { break_minutes: 30, break_at: '12:00' }))
  it('every drag, anywhere, leaves parts that touch and never overlap, on the quarter hour', () => {
    let x = l, seed = 7; const rnd = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n }
    for (let k = 0; k < 4000; k++) { const to = rnd(3000) - 400, n = x.parts.length, i = rnd(n + 1), what = rnd(5); x = what < 3 ? dragEdge(x, i, to) : what === 3 ? dragAll(x, to) : dragBreak(x, x.parts.findIndex(p => p.kind === 'break'), to); sound(x); for (const e of edgesOf(x)) expect(e % 15).toBe(0) }
  })
  it('an end takes a new time and nothing else moves', () => { expect(edgesOf(dragEdge(l, 0, 487))).toEqual([480, 720, 750, 900]); expect(edgesOf(dragEdge(l, 3, 1021))).toEqual([540, 720, 750, 1020]) })
  it('an end stops at the break', () => { expect(edgesOf(dragEdge(l, 0, 800))[0]).toBe(705); expect(endOf(dragEdge(l, 3, 0))).toBe(765) })
  it('a break’s edge takes from its neighbour and the shift keeps its length', () => { expect(edgesOf(dragEdge(l, 2, 780))).toEqual([540, 720, 780, 900]); expect(edgesOf(dragEdge(l, 1, 700))).toEqual([540, 705, 750, 900]); expect(edgesOf(dragBreak(l, 1, 600))).toEqual([540, 600, 630, 900]) })
  it('a break of 20 minutes lands back on the quarter hour when its line is dragged', () => { const t = lineOf(sh('09:00', '15:00', { break_minutes: 20, break_at: '12:00' })); expect(edgesOf(dragEdge(t, 2, 752))[2]).toBe(750) })
  it('past midnight: the finish is the next morning; the start stays on its own day', () => {
    const n = lineOf(sh('18:00', '23:00')), late = dragEdge(n, 1, 1562); expect(endOf(late)).toBe(1560); expect(toShift(late, sh('18:00', '23:00'))).toMatchObject({ start_time: D + 'T18:00:00', end_time: '2027-02-02T02:00:00', hours: 8 })
    expect(dragAll(n, 1500).start).toBe(1425); expect(dragAll(n, -90).start).toBe(0); expect(endOf(dragEdge(n, 1, 9999)) - 1080).toBe(1425)
    expect(lineOf(toShift(late, sh('18:00', '23:00')))).toEqual(late)
  })
})
describe('what is written back', () => {
  it('paid hours are the server’s, on ordinary days, past midnight and on both days the clocks change', () => {
    for (const day of ['2027-02-01', '2027-04-04', '2027-10-03']) for (const [a, z, b] of [['09:00', '15:00', 30], ['00:30', '06:15', 0], ['20:00', '03:00', 45], ['01:00', '04:00', 0]] as const) { const s = toShift(lineOf(sh(a, z, { break_minutes: b }, day)), sh(a, z, { break_minutes: b }, day)); const stored = usableShifts([s], 'Australia/Melbourne').shifts[0]; expect(s.hours, day + a).toBe(paidHours(stored)); expect(stored).toMatchObject({ start_time: s.start_time, end_time: s.end_time, break_minutes: b }) }
  })
  it('opening a shift and changing nothing keeps its times, break minutes and areas', () => { const p = sh('09:00', '15:00', { break_minutes: 30, area_id: 'bar', area_name: 'Bar' }), n = toShift(lineOf(p), p); expect(n).toMatchObject({ start_time: p.start_time, end_time: p.end_time, break_minutes: 30, area_id: 'bar' }) })
  it('a break with no room to draw is kept, not lost', () => { const p = sh('09:00', '09:45', { break_minutes: 30 }); expect(spareBreak(p)).toBe(30); expect(toShift(lineOf(p), p, spareBreak(p)).break_minutes).toBe(30) })
  it('two areas, and one again', () => { const c = splitAt(lineOf(sh('09:00', '15:00', { area_id: 'bar', area_name: 'Bar' })), 722)!; expect(edgesOf(c)).toEqual([540, 720, 900]); c.parts[1] = { ...c.parts[1], area_id: 'fl', area_name: 'Floor' }; expect(toShift(c, sh('09:00', '15:00')).parts).toHaveLength(2); expect(splitAt(c, 541)!.parts.map(p => p.min)).toEqual([15, 165, 180]); expect(splitAt(c, 200)).toBeNull() })
  it('a break where you press, and one more hour after', () => { expect(edgesOf(breakAt(newLine(D, 540, 900, 0), 660)!)).toEqual([540, 645, 675, 900]); expect(breakAt(newLine(D, 540, 580, 0), 560)).toBeNull(); expect(endOf(addPart(newLine(D, 540, 900, 0), 'after')!)).toBe(960); expect(addPart(newLine(D, 0, 300, 0), 'before')).toBeNull(); expect(addPart(newLine(D, 30, 300, 0), 'before')!.start).toBe(0) })
  it('typed times are kept to the minute, and a finish before the start is the next morning', () => { const l = newLine(D, 540, 900, 0); expect(endOf(typedEnd(l, '15:20'))).toBe(920); expect(endOf(typedEnd(l, '02:00'))).toBe(1560); expect(typedStart(l, '08:50').start).toBe(530); expect(endOf(typedStart(l, '08:50'))).toBe(900) })
})
describe('the hours along the top', () => {
  it('opens on the shop’s hours, wider for a shift outside them, and stretches', () => { expect(hoursFor(newLine(D, 540, 900, 0), { from: 6, to: 17 })).toEqual({ from: 6, to: 17 }); expect(hoursFor(newLine(D, 300, 1500, 0), { from: 6, to: 17 })).toEqual({ from: 4, to: 26 }); expect(stretch({ from: 0, to: 36 }, -1)).toEqual({ from: 0, to: 36 }); expect(stretch({ from: 6, to: 17 }, 1).to).toBe(18) })
})
describe('putting one down', () => {
  const c = { near: [], unavailable: [{ staff_member_id: 'ana', day_of_week: null, specific_date: D, unavailable_from: '14:00:00', unavailable_until: '16:00:00' }], leave: [{ staff_id: 'ana', start_date: D, end_date: D, status: 'approved', part: { from: '06:00', to: '08:00' } }], rest_hours: 10 } as never
  it('free time is what is left between leave, other shifts and what they can’t work', () => { expect(freeAround('ana', D, 600, [], c)).toEqual({ from: 480, to: 840 }); expect(freeAround('ana', D, 900, [], c)).toBeNull(); expect(freeAround('ana', D, 420, [], c)).toBeNull(); expect(freeAround('ana', D, 1000, [sh('18:00', '20:00')], c)).toEqual({ from: 960, to: 1080 }); expect(freeAround('ben', D, 900, [], c)).toEqual({ from: 0, to: 2880 }) })
  it('a click never lands outside it: moved first, cut only when it must be', () => { expect(clickSpan(600, 240, { from: 480, to: 840 })).toEqual({ from: 600, to: 840 }); expect(clickSpan(720, 240, { from: 480, to: 840 })).toEqual({ from: 600, to: 840 }); expect(clickSpan(720, 600, { from: 480, to: 840 })).toEqual({ from: 480, to: 840 }); expect(clickSpan(500, 240, { from: 480, to: 530 })).toBeNull(); expect(clickSpan(1430, 360, { from: 0, to: 2880 })!.from).toBe(1410) })
  it('usual shifts, length and break come from the shop’s own, never made up', () => {
    const own = [sh('07:00', '15:00', { break_minutes: 30 }), sh('07:00', '15:00', { break_minutes: 30 }), sh('07:00', '15:00'), sh('10:00', '16:00', { break_minutes: 30 })]
    expect(usualShifts(own)).toEqual([{ start: '07:00', end: '15:00', break_minutes: 30, times: 3 }]); expect(usualShifts(own.slice(2)).map(u => u.start)).toEqual(['07:00', '10:00']); expect(usualShifts([])).toEqual([]); expect(usualLength(own)).toBe(480); expect(usualLength([])).toBeNull()
    expect(usualBreak(480, own, () => 99)).toBe(30); expect(usualBreak(180, own, () => 0)).toBe(0); expect(usualBreak(600, [], h => (h > 5 ? 30 : 0))).toBe(30); expect(usualBreak(45, [], () => 30)).toBe(0)
  })
})
