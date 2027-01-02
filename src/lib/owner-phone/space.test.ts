import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { spaceApps, HOME_APPS, dockApps, systemApps } from './apps'
import { count, drum, herLines, isLow, isRoom, MOST, onShelf, satFor, standing, weekOf, type ShelfItem } from './space'

const item = (o: Partial<ShelfItem>): ShelfItem => ({ id: 'x', name: 'Milk', group: 'Dairy', stock: 5, reorder_at: 0, target: 0, price: null, image: null, ...o })

describe('ARIA-PHONE-6 — the shop in 3D tells the truth', () => {
  it('each 3D app opens a room that exists, and hides only itself', () => {
    for (const a of spaceApps('x')) { const r = a.href.split('/').pop()!; expect(isRoom(r) || r === 'replay' || existsSync('src/app/owner/[slug]/' + r + '/page.tsx'), a.href).toBe(true) }
    expect(existsSync('src/app/owner/[slug]/space/[room]/page.tsx')).toBe(true)
    const ids = [...HOME_APPS, ...dockApps('x'), ...spaceApps('x'), ...systemApps('android')].map(a => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('the rooms only read: nothing in them can take money or change stock', () => {
    const data = readFileSync('src/lib/owner-app/space-data.ts', 'utf8'), route = readFileSync('src/app/api/owner/space/route.ts', 'utf8')
    expect(data).not.toMatch(/\.(insert|update|upsert|delete|rpc)\(/)
    expect(route).not.toMatch(/export (async function|const) (POST|PUT|PATCH|DELETE)/)
    expect(route).toContain('requireOwner')
  })
  it('a table nobody timed gets no time', () => {
    const now = Date.parse('2027-01-02T12:00:00Z')
    expect(satFor({ occupied_since: null, seated_at: null }, now)).toBeNull()
    expect(satFor({ occupied_since: null, seated_at: '2027-01-02T11:22:00Z' }, now)).toBe('38 min')
    expect(satFor({ occupied_since: '2027-01-02T10:55:00Z', seated_at: null }, now)).toBe('1 h 5 min')
    expect(satFor({ occupied_since: '2026-12-20T10:55:00Z', seated_at: null }, now)).toBeNull()
  })
  it('the shelf is empty only when the stock is, and low only at the owner’s own level', () => {
    expect(standing(item({ stock: 0, target: 20 }))).toBe(0)
    expect(standing(item({ stock: 1, target: 200 }))).toBe(1)
    expect(standing(item({ stock: 10, target: 20 }))).toBe(3)
    expect(standing(item({ stock: 900, target: 20 }))).toBe(5)
    expect(isLow(item({ stock: 3, reorder_at: 0 }))).toBe(false)
    expect(isLow(item({ stock: 3, reorder_at: 3 }))).toBe(true)
    expect(count(0)).toBe('None left')
  })
  it('low stock stands in front, and a shelf that is too long says how many there are', () => {
    const l = [...Array.from({ length: 90 }, (_, i) => item({ id: String(i), name: 'A' + i })), item({ id: 'low', name: 'Zed', stock: 0 })]
    const s = onShelf(l, null)
    expect(s.items[0].id).toBe('low'); expect(s.items.length).toBe(MOST); expect(s.of).toBe(91)
    expect(onShelf(l, 'low').items.map(i => i.id)).toEqual(['low'])
    for (const n of [1, 22, 23, 50, MOST]) { const d = drum(n); expect(d.levels * d.round).toBeGreaterThanOrEqual(n) }
  })
  it('a day without sales stays in the week, and nothing is made up for it', () => {
    const w = weekOf([{ date: '2027-01-01', revenue: 50, by_hour: { '9': 20, '14': 30 } }], ['2026-12-31', '2027-01-01'])
    expect(w.days[0]).toEqual({ date: '2026-12-31', revenue: 0, by_hour: {} })
    expect([w.from, w.to, w.top, w.total]).toEqual([9, 14, 30, 50]); expect(w.best).toEqual({ date: '2027-01-01', hour: 14, value: 30 })
    expect(weekOf([], ['2027-01-01']).best).toBeNull()
  })
  it('Aria only says what the phone knows, waiting first, and opens only what is waiting', () => {
    expect(herLines({ waiting: [], ahead: null, next: null })).toEqual([{ text: 'All quiet. Nothing is waiting for you.' }])
    const l = herLines({ waiting: [1, 2, 3].map(n => ({ key: 'k' + n, title: 'Thing ' + n, asked: 1 })), ahead: '$20 ahead', next: null })
    expect(l[0].key).toBe('k1'); expect(l.filter(x => x.key).length).toBe(2); expect(l.some(x => x.text.includes('3 things'))).toBe(true)
  })
})
