import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { drawn, edgeFill, front, isPage, readSaved, step, type Win } from './windows'
import { APPS, DOCK, PAGES, appsFor, search } from './apps'
import { againstUsual, arrangeFor, keepWay, placesOf, readWays, WAYS } from './ways'
import { readLook, THEMES, tooSlow } from './themes'
const A = { w: 1300, h: 640 }, ask = (id: string) => ({ id, app: id, title: id, route: '/dashboard/' + id, w: 900, h: 560 })
const open = (...ids: string[]) => ids.reduce((w, id) => step(w, { do: 'open', win: ask(id) }, A), [] as Win[])

describe('windows', () => {
  it('opening twice brings the same one forward, not a second copy', () => { const w = step(open('a', 'b'), { do: 'open', win: ask('a') }, A); expect(w).toHaveLength(2); expect(front(w)?.id).toBe('a') })
  it('new ones open on screen, and not on top of each other', () => { const w = open('a', 'b', 'c', 'd', 'e', 'f'); for (const x of w) { const d = drawn(x, A); expect(d.x >= 0 && d.y >= 0 && d.x + d.w <= A.w && d.y + d.h <= A.h).toBe(true) } expect(new Set(w.slice(0, 5).map(x => x.x)).size).toBeGreaterThan(3) })
  it('one can never be lost off a smaller screen', () => { const w = step(open('a'), { do: 'move', id: 'a', x: 5000, y: 5000 }, A), d = drawn(w[0], { w: 900, h: 500 }); expect(d.x).toBeLessThanOrEqual(780); expect(d.y).toBeLessThanOrEqual(456) })
  it('the edges fill, and moving lets go again', () => { expect(edgeFill(3, 200, A)).toBe('left'); expect(edgeFill(1298, 200, A)).toBe('right'); expect(edgeFill(600, 2, A)).toBe('full'); expect(edgeFill(600, 200, A)).toBeNull(); expect(step(step(open('a'), { do: 'fill', id: 'a', fill: 'left' }, A), { do: 'move', id: 'a', x: 5, y: 5 }, A)[0].fill).toBeNull() })
  it('side by side never overlaps', () => { const w = step(open('a', 'b', 'c'), { do: 'tile' }, A).map(x => drawn(x, { w: 1300, h: 900 })).sort((p, q) => p.x - q.x || p.y - q.y); expect(w[0].x + w[0].w).toBeLessThanOrEqual(w[1].x) })
  it('moving the dock keeps windows on the desktop', () => { const w = step(step(open('a', 'b', 'c'), { do: 'tile' }, A), { do: 'refit', was: A }, { w: 1200, h: 700 }); for (const x of w) expect(x.x + x.w).toBeLessThanOrEqual(1200) })
  it('hiding everything a second time brings it back', () => { const w = step(open('a', 'b'), { do: 'hideAll' }, A); expect(front(w)).toBeNull(); expect(front(step(w, { do: 'hideAll' }, A))).not.toBeNull() })
  it('on a phone a window is the screen', () => { expect(drawn(open('a')[0], { w: 390, h: 700 })).toEqual({ x: 0, y: 0, w: 390, h: 700 }) })
})
describe('the Till keeps room to sell, and ways of working', () => {
  const at = (w: Win[], a: typeof A) => w.filter(x => !x.hidden).map(x => ({ id: x.id, ...drawn(x, a, w) })), till = (a: typeof A) => step(step(step([], { do: 'open', win: { ...ask('till'), min: 800 } }, a), { do: 'open', win: ask('b') }, a), { do: 'open', win: ask('c') }, a)
  const apart = (l: Array<{ x: number; y: number; w: number; h: number }>) => l.every((p, i) => l.slice(i + 1).every(q => p.x + p.w <= q.x + 1 || q.x + q.w <= p.x + 1 || p.y + p.h <= q.y + 1 || q.y + q.h <= p.y + 1))
  it('side by side: the Till gets the big part even when it is not in front', () => { const l = at(step(till(A), { do: 'tile' }, A), A); expect(l.find(x => x.id === 'till')!.w).toBeGreaterThanOrEqual(800); expect(l).toHaveLength(3); expect(apart(l)).toBe(true) })
  it('no room beside it: the Till has the desktop and the rest wait in the dock, still open', () => { const S = { w: 1000, h: 640 }, w = step(till(S), { do: 'tile' }, S); expect(at(w, S).map(x => [x.id, x.w])).toEqual([['till', 1000]]); expect(w).toHaveLength(3) })
  it('snapped to a half it still has its room, and the one on the other half gets the rest', () => { const w = step(step(step(till(A), { do: 'hide', id: 'c' }, A), { do: 'fill', id: 'b', fill: 'right' }, A), { do: 'fill', id: 'till', fill: 'left' }, A), l = at(w, A); expect(l.find(x => x.id === 'till')!.w).toBe(800); expect(apart(l)).toBe(true) })
  it('it cannot be dragged narrower than it works', () => { const w = step(till(A), { do: 'size', id: 'till', box: { w: 300 } }, A); expect(w.find(x => x.id === 'till')!.w).toBe(800) })
  for (const a of [A, { w: 1440, h: 760 }, { w: 1900, h: 900 }, { w: 1100, h: 600 }]) it(`each way of working fits ${a.w} wide, nothing on top of anything`, () => { for (const k of WAYS) { const l = at(step(open('x'), arrangeFor(k, 'cafe'), a), a); expect(apart(l), k.id).toBe(true); for (const b of l) expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= a.w && b.y + b.h <= a.h + 1, k.id).toBe(true); expect(l.some(x => x.id === 'x')).toBe(false) } })
  it('a bottle shop sells without a kitchen window', () => { const x = arrangeFor(WAYS[0], 'liquor'); expect(x.do === 'arrange' && x.wins.map(w => w.id)).toEqual(['till', 'orders']) })
  it('every page a way opens is there', () => { for (const k of WAYS) for (const id of k.apps) if (id.startsWith('page:')) expect(existsSync(`src/app${id.slice(5)}/page.tsx`), id).toBe(true) })
  it('the owner’s own layout comes back where it was, and a broken one is left out', () => {
    const w = step(till(A), { do: 'tile' }, A), k = keepWay('Friday rush', w, A, x => drawn(x, A, w)), back = readWays(JSON.stringify([k, { id: 'own:x', name: 'x', apps: ['till'] }, { id: 'sell', name: 'no', apps: [], at: [] }]))
    expect(back.map(x => x.name)).toEqual(['Friday rush']); const again = at(step([], { ...arrangeFor({ ...back[0], apps: back[0].apps.map(x => (x === 'till' ? x : 'stock')) }, 'cafe') }, A), A); expect(Math.abs(again.find(x => x.id === 'till')!.w - at(w, A).find(x => x.id === 'till')!.w)).toBeLessThan(3)
    expect(placesOf(w)).toBe(placesOf(w.slice().reverse())); expect(placesOf(step(w, { do: 'move', id: 'b', x: 1, y: 1 }, A))).not.toBe(placesOf(w))
  })
  it('sales are measured against a usual day only up to now, and not at all with too little behind them', () => {
    const v = { phase: 'running' as const, overdue: false, now_hour: 9.5, sales: { total: 200, count: 4, by_hour: {}, usual_by_hour: { 8: 100, 9: 100, 10: 500 }, usual_days: 3, usual_total: 700 } }
    expect(againstUsual(v)).toEqual({ by: 50, usual: 150 }); expect(againstUsual({ ...v, sales: { ...v.sales, usual_days: 1 } })).toBeNull(); expect(againstUsual({ ...v, phase: 'closed' })).toBeNull()
  })
})
describe('what it will open', () => {
  it('only Aria pages, and never itself or another site', () => { for (const r of ['https://evil.example', '//evil.example', 'javascript:alert(1)', '/canopy', '/login', '/dashboard/../canopy']) expect(isPage(r)).toBe(false); expect(isPage('/pos/terminal')).toBe(true) })
  it('a saved layout is checked before it is used', () => { const good = open('till')[0]; expect(readSaved(JSON.stringify([good, { ...good, id: 'x', route: 'https://evil.example' }, { ...good, id: 'y', x: 'z' }]), a => a === 'till').map(w => w.id)).toEqual(['till']); expect(readSaved('{nonsense', () => true)).toEqual([]) })
  it('every app has a picture and a page that exists', () => {
    for (const a of APPS) { expect(existsSync(`public/canopy/icons/${a.icon}.webp`), a.id).toBe(true); const page = a.route?.split('#')[0]; if (page) expect([`src/app${page}/page.tsx`, `src/app/pos/(fullscreen)${page.slice(4)}/page.tsx`].some(f => existsSync(f)), a.route ?? a.id).toBe(true) }
    for (const id of DOCK) expect(APPS.some(a => a.id === id)).toBe(true); expect(existsSync('public/canopy/icons/puzzle.webp')).toBe(true)
  })
  it('staff get the till and orders only, in search as well', () => { expect(appsFor('cafe', true).map(a => a.id)).toEqual(['till', 'orders']); expect(search('payroll', appsFor('cafe', true), true)).toEqual([]) })
  it('a bottle shop has no kitchen', () => { expect(appsFor('liquor', false).some(a => a.id === 'kitchen')).toBe(false); expect(appsFor('cafe', false).some(a => a.id === 'kitchen')).toBe(true) })
  it('search finds pages that are not apps', () => { expect(PAGES.length).toBeGreaterThan(20); expect(search('payroll', appsFor('cafe', false), false).some(a => a.route?.includes('payroll'))).toBe(true) })
})
describe('themes', () => {
  it('each sets the same colours and has its pictures', () => { const k = Object.keys(THEMES[0].vars).sort(); for (const t of THEMES) { expect(Object.keys(t.vars).sort()).toEqual(k); expect(existsSync('public' + t.art) && existsSync('public' + t.soft)).toBe(true) } })
  it('a broken setting falls back', () => { expect(readLook('{x').theme).toBe('aurora'); expect(readLook('{"theme":"gone","dock":"up","v":2}')).toMatchObject({ theme: 'aurora', dock: 'theme' }) })
  it('a computer from before the new design starts on it once, keeps its other choices, and can go back', () => { expect(readLook('{"theme":"forest","big":true}')).toMatchObject({ theme: 'aurora', big: true }); expect(readLook('{"theme":"forest","v":2}').theme).toBe('forest') })
  it('one slow frame is not a slow computer', () => { expect(tooSlow([...Array(30).fill(16), 400])).toBe(false); expect(tooSlow(Array(30).fill(40))).toBe(true) })
})

describe('what is sent to the server', () => {
  it('only the desktop app folder at the top is left out, never src/app/canopy (a bare "canopy" left out every folder of that name)', () => {
    const left = readFileSync('.vercelignore', 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
    expect(left).toContain('/canopy'); expect(left.filter(l => !l.startsWith('/'))).toEqual([])
  })
})

describe('a page in a window', () => {
  it('the window only folds away menus; light pages come from Aria’s own light mode, and only with a light look (founder, 26 Dec 2026 and 2 Jan 2027)', () => {
    const f = readFileSync('src/components/canopy/Frame.tsx', 'utf8'), css = f.slice(f.indexOf('const FOLD'), f.indexOf('export default'))
    expect(css.slice(0, css.indexOf('const pick'))).not.toMatch(/background|--bg-|--violet|--terminal/); expect(f).not.toMatch(/data-ax-dark/); expect(readFileSync('src/components/canopy/Desktop.tsx', 'utf8')).toContain('light={theme.air ? inkOf(theme) : null}')
  })
})
