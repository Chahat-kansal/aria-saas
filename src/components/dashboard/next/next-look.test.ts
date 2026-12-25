import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { build, OUT } from '../../../../scripts/ui/build-look'
import { lookFrom } from '@/lib/ui/look'
import { parseColour, recolour } from '@/lib/ui/look-paint'
import { AREAS, areaOf, groupByArea, NOT_LISTED, UNLISTED } from './areas'
import { readDays, summarise } from './home-figures'

const root = process.cwd(), read = (p: string) => readFileSync(join(root, p), 'utf8')
const pages: string[] = []
const go = (d: string, r: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) go(p, `${r}/${f}`); else if (f === 'page.tsx') pages.push(r) } }
go(join(root, 'src/app/dashboard'), '/dashboard')
const sidebar = read('src/components/dashboard/Sidebar.tsx'), menu = [...sidebar.matchAll(/href: '([^']+)',\s*label: '([^']+)'/g)].map(m => ({ href: m[1], label: m[2] }))

describe('the new look removes nothing', () => {
  it('every dashboard page can be reached: from the menu, from Everything, or from the page it belongs to', () => {
    const known = new Set([...menu.map(m => m.href.split(/[?#]/)[0]), ...UNLISTED.map(u => u.href), ...NOT_LISTED])
    expect(pages.filter(p => !known.has(p) && !p.includes('['))).toEqual([])
  })
  it('Everything points only at pages that exist', () => { expect(UNLISTED.filter(u => !existsSync(join(root, 'src/app', u.href, 'page.tsx'))).map(u => u.href)).toEqual([]) })
  it('every menu link lands in exactly one area', () => {
    const g = groupByArea(menu); expect(g.reduce((n, a) => n + a.items.length, 0)).toBe(menu.length)
    expect(areaOf('/dashboard/something-new')).toBe('Home'); expect(new Set(AREAS).size).toBe(AREAS.length)
  })
  it('the menu is handed everything today\'s sidebar has', () => {
    const call = sidebar.slice(sidebar.indexOf('return <NextNav'), sidebar.indexOf('/>;', sidebar.indexOf('return <NextNav')))
    for (const p of ['items', 'more', 'counts', 'locked', 'businesses', 'onSwitch', 'plan', 'health', 'healthNeedsData', 'collapsed', 'setCollapsed', 'onNavigate', 'onSignOut']) expect(call, p).toContain(p + '={')
    const nav = read('src/components/dashboard/next/NextNav.tsx'); for (const href of ['/dashboard/ask-aria', '/dashboard/settings', '/profile', '/businesses', '/dashboard/billing']) expect(nav, href).toContain(href)
    const bar = read('src/components/dashboard/next/NextBar.tsx'); for (const x of ['SchedulePDFButton', 'showAriaBriefing', 'OPEN_COMMAND_EVENT']) expect(bar).toContain(x)
  })
  it('knows every colour typed into a class name. If this fails: npx tsx scripts/ui/build-look.ts', () => { expect(readFileSync(OUT, 'utf8') === build()).toBe(true) })
  it('its styles answer only to the switch', () => {
    const css = read('src/styles/look-next.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\("[^"]*"\)/g, 'u').replace(/@import[^;]+;/, '').replace(/@media[^{]+\{/g, '').replace(/@keyframes[^{]+\{[^}]*\{[^}]*\}\s*\}/g, '')
    for (const m of css.matchAll(/([^{}]+)\{/g)) expect(m[1].trim(), m[1]).toMatch(/^(:where\()?html\[data-look\^?="next"\]|^\.nx-/)
    expect(read('src/styles/look-next.generated.css').split('\n').slice(1).filter(l => l && !l.startsWith('html[data-look="next"]'))).toEqual([])
  })
})
describe('the switch', () => {
  it('is off until asked for, and the address wins', () => { expect([lookFrom('', null), lookFrom('', 'junk'), lookFrom('?look=next', null), lookFrom('?look=now', 'next'), lookFrom('?x=1', 'next')]).toEqual(['now', 'now', 'next', 'now', 'next']) })
})
describe('the painter', () => {
  const to = (c: string, k: 'text' | 'bg' | 'line') => recolour(parseColour(c)!, k)
  it('keeps meaning: red stays a warning, green a mark, and a brand its own colour', () => {
    expect([to('#ef4444', 'text'), to('#f59e0b', 'text'), to('#1D9E75', 'text'), to('#13131a', 'bg'), to('#1D9E75', 'bg'), to('#fff', 'bg')]).toEqual(['var(--nx-bad)', 'var(--nx-warn)', 'var(--nx-lime)', 'var(--nx-card)', 'ACCENT', 'WHITE'])
    expect(to('#1877f2', 'bg')).toBeNull(); expect(to('#fef3c7', 'bg')).toBe('rgb(240 163 94/.12)'); expect(to('rgba(0,0,0,0)', 'bg')).toBeNull()
  })
  it('leaves alone what the owner coloured: a price ticket prints in its own colours', () => {
    for (const [f, n] of [['components/tickets/PriceTicketApp.tsx', 2], ['app/dashboard/website-chat/page.tsx', 1], ['app/dashboard/studio/page.tsx', 1], ['app/dashboard/staff/page.tsx', 1], ['app/dashboard/staff/new/page.tsx', 1], ['app/dashboard/staff/messages/page.tsx', 1], ['app/dashboard/staff/[id]/page.tsx', 1], ['app/dashboard/staff/inventory-team/page.tsx', 3], ['components/staff/RosterGrid.tsx', 1], ['components/dashboard/LoyaltyExtensions.tsx', 2]] as const) expect(read('src/' + f).match(/\bdata-own\b/g)?.length, f).toBe(n)
  })
  it('a phone can always open the menu: the bottom tabs clear the browser toolbar, and the top bar has a button too', () => {
    expect(read('src/styles/look-next.css')).toMatch(/\.aria-shell \{ height: 100dvh; \}/)
    expect(read('src/components/dashboard/next/NextBar.tsx').match(/onClick=\{onMenu\}/g)?.length).toBe(2)
  })
})
describe('the figures on Home', () => {
  const rows = [1, 2, 3, 4].map((v, i) => ({ date: `2026-05-0${i + 1}`, revenue: v * 10, count: v }))
  it('compares with the same number of days before', () => { const s = summarise(rows, 2); expect([s.total, s.before, s.count, s.best]).toEqual([70, 30, 7, 1]); expect(s.change).toBeCloseTo(133.33, 1) })
  it('makes no comparison when there is nothing before', () => { expect(summarise(rows.map((r, i) => (i < 2 ? { ...r, revenue: 0 } : r)), 2).change).toBeNull(); expect(summarise(rows.slice(1), 2).change).toBeNull() })
  it('reads a long period in weeks, fills quiet days with 0, and refuses a week the database cut short', async () => {
    const asked: string[] = [], get = (full: boolean) => async (q: string) => { asked.push(q); return { today: '2026-05-31', daily: q === 'days=7' ? [{ date: '2026-05-31', revenue: 5, count: 1 }] : [], summary: { transaction_count: full ? 1000 : 3 } } }
    const d = await readDays(30, get(false)); expect(d).toHaveLength(30); expect([d![0].date, d![29].revenue, d![3].revenue]).toEqual(['2026-05-02', 5, 0])
    expect(asked).toEqual(['days=7', 'from=2026-05-18&to=2026-05-24', 'from=2026-05-11&to=2026-05-17', 'from=2026-05-04&to=2026-05-10', 'from=2026-05-02&to=2026-05-03']); expect(await readDays(30, get(true))).toBeNull()
  })
})
