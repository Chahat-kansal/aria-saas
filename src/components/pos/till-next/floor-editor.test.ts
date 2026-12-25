import { describe, expect, it } from 'vitest'
import { editRoomOf, groundAt, isOutside, pinsOf, spotsOf, touching, type FloorRow } from './floor-scene'
import { STARTERS } from './starter-rooms'

const row = (id: string, pos_x: number, pos_y: number, more: Partial<FloorRow> = {}): FloorRow => ({ id, name: id, pos_x, pos_y, width: 64, height: 64, ...more })
const hit = (a: FloorRow, b: FloorRow) => { const [x, y] = spotsOf([a, b]); return touching(x, y) }
const A = 1130 / 723

describe('the room editor', () => {
  it('a finger on a label lands on that table, so a table goes where it is dropped', () => {
    const rows = [row('1', 80, 80), row('2', 560, 400)], room = editRoomOf(rows)
    for (const p of pinsOf(rows, A, room, true)) { const g = groundAt(room, A, p.x / 100, p.y / 100, 0.8), s = spotsOf(rows).find(a => a.row.id === p.row.id)!; expect(g.x).toBeCloseTo(s.x, 2); expect(g.z).toBeCloseTo(s.z, 2) }
  })
  it('knows when tables touch, turned ones included', () => {
    expect(hit(row('1', 0, 0), row('2', 60, 0))).toBe(true)
    expect(hit(row('1', 0, 0), row('2', 70, 0))).toBe(false)
    expect(hit(row('1', 0, 0), row('2', 70, 0, { rotation: 45 }))).toBe(true)
    expect(hit(row('1', 0, 0, { width: 200, height: 20 }), row('2', 60, 60, { width: 20, height: 20 }))).toBe(false)
    expect(hit(row('1', 0, 0, { width: 200, height: 20, rotation: 90 }), row('2', 90, 60, { width: 20, height: 20 }))).toBe(true)
  })
  it('the room keeps its corner while a table is dragged about', () => {
    const a = editRoomOf([row('1', 200, 200)]), b = editRoomOf([row('1', 0, 0)]); expect([a.x0, a.z0]).toEqual([b.x0, b.z0])
  })
  it('starter rooms are ready to use: no two things touch, no two tables share a name, everything is a whole number', () => {
    for (const s of STARTERS) {
      const spots = spotsOf(s.rows), names = s.rows.filter(r => r.element_type === 'table').map(r => r.name)
      spots.forEach((a, i) => spots.slice(i + 1).forEach(b => expect(touching(a, b), `${s.name}: ${a.row.name} and ${b.row.name}`).toBe(false)))
      expect(new Set(names).size).toBe(names.length); expect(names.length).toBe(Number(s.about.match(/^\d+/)?.[0] ?? names.length) + (s.name === 'Inside and out' ? 6 : 0))
      for (const r of s.rows) for (const v of [r.pos_x, r.pos_y, r.width, r.height, r.seats]) expect(Number.isInteger(v)).toBe(true)
    }
  })
  it('reads outdoors from the area names shops already use', () => {
    expect(['Patio', 'Outside', 'Footpath'].every(seating_area => isOutside(row('1', 0, 0, { seating_area })))).toBe(true); expect(isOutside(row('1', 0, 0, { seating_area: 'Window', section: 'Main' }))).toBe(false)
  })
})
