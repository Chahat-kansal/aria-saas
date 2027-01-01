import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { drawn, edgeFill, front, isPage, readSaved, step, type Win } from './windows'
import { APPS, DOCK, PAGES, appsFor, search } from './apps'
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
  it('a broken setting falls back', () => { expect(readLook('{x').theme).toBe('forest'); expect(readLook('{"theme":"gone","dock":"up"}')).toMatchObject({ theme: 'forest', dock: 'theme' }) })
  it('one slow frame is not a slow computer', () => { expect(tooSlow([...Array(30).fill(16), 400])).toBe(false); expect(tooSlow(Array(30).fill(40))).toBe(true) })
})

describe('what is sent to the server', () => {
  it('only the desktop app folder at the top is left out, never src/app/canopy (a bare "canopy" left out every folder of that name)', () => {
    const left = readFileSync('.vercelignore', 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
    expect(left).toContain('/canopy'); expect(left.filter(l => !l.startsWith('/'))).toEqual([])
  })
})

describe('a page in a window', () => {
  it('keeps its own colours: the window folds away menus and changes nothing else (founder, 26 Dec 2026)', () => {
    const f = readFileSync('src/components/canopy/Frame.tsx', 'utf8'), css = f.slice(f.indexOf('const FOLD'), f.indexOf('export default'))
    expect(css).not.toMatch(/background|--bg-|--violet|--terminal/); expect(f).not.toMatch(/dataset\.theme|data-ax-dark/)
  })
})
