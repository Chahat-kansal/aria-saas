import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { dockApps, HOME_APPS, systemApps, phoneKind, libraryLinks, readArrangement, showGlance, GLANCE_AFTER_MS, badgeText, EMPTY, rowsThatFit } from './apps'

describe('ARIA-PHONE-1 — every icon opens something real', () => {
  it('each Aria icon points at a page that exists in this repo', () => {
    for (const a of [...HOME_APPS, ...dockApps('sip-ff5055')]) {
      const path = a.href.replace(/^\/owner\/[^/]+/, '/owner/[slug]')
      expect(existsSync('src/app' + path + '/page.tsx'), a.label + ' → ' + path).toBe(true)
    }
  })
  it('the phone never opens the selling till', () => {
    const all = [...HOME_APPS, ...dockApps('x'), ...libraryLinks([[{ href: '/pos', label: 'AriaPOS' }, { href: '/pos/terminal', label: 'Till' }, { href: '/dashboard', label: 'Dashboard' }]], 'cafe', [])]
    expect(all.some(a => a.href === '/pos' || a.href.startsWith('/pos/'))).toBe(false)
  })
  it('ids are unique, so a hidden icon hides only itself', () => {
    const ids = [...HOME_APPS, ...dockApps('x'), ...systemApps('android')].map(a => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('the phone’s own apps', () => {
  it('an iPhone gets no dead Phone icon', () => {
    expect(systemApps('ios').map(a => a.id)).not.toContain('sys-phone')
    expect(systemApps('android').map(a => a.id)).toContain('sys-phone')
  })
  it('tells phones apart, including an iPad that says it is a Mac', () => {
    expect(phoneKind('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe('ios')
    expect(phoneKind('Mozilla/5.0 (Macintosh)', 5)).toBe('ios')
    expect(phoneKind('Mozilla/5.0 (Linux; Android 15)')).toBe('android')
    expect(phoneKind('Mozilla/5.0 (Windows NT 10.0)')).toBe('other')
  })
})

describe('all apps list', () => {
  const list = [{ href: '/dashboard/a', label: 'B' }, { href: '/dashboard/a', label: 'B again' }, { href: '/dashboard/warehouse/lots', label: 'Lots' }, { href: '/visa/news', label: 'News' }, { href: '/dashboard/bookings', label: 'Bookings', industryFlag: 'nav_bookings' }]
  it('lists each page once, and only the areas this business has', () => {
    expect(libraryLinks([list], 'cafe', []).map(l => l.label)).toEqual(['B', 'Bookings'])
    expect(libraryLinks([list], 'warehouse', []).map(l => l.label)).toContain('Lots')
  })
  it('keeps out what the owner switched off', () => {
    expect(libraryLinks([list], 'cafe', ['nav_bookings']).map(l => l.label)).toEqual(['B'])
  })
})

describe('saved arrangement', () => {
  it('a broken save shows the normal phone', () => {
    for (const bad of [null, '', '{', '[]', '{"hidden":5}']) expect(readArrangement(bad)).toEqual(EMPTY)
  })
  it('never keeps an icon that leads outside Aria', () => {
    const r = readArrangement(JSON.stringify({ hidden: ['stock', 3], added: [{ href: 'https://evil.example', label: 'x' }, { href: '//evil.example', label: 'x' }, { href: '/dashboardevil', label: 'x' }, { href: '/dashboard/seo', label: 'SEO' }] }))
    expect(r).toEqual({ hidden: ['stock'], added: [{ href: '/dashboard/seo', label: 'SEO' }] })
  })
})

describe('glance screen and badges', () => {
  it('appears after a break, not on every trip home', () => {
    expect(showGlance(null, 1000)).toBe(true)
    expect(showGlance(1000, 1000 + GLANCE_AFTER_MS - 1)).toBe(false)
    expect(showGlance(1000, 1000 + GLANCE_AFTER_MS)).toBe(true)
  })
  it('caps long counts', () => { expect(badgeText(361)).toBe('99+'); expect(badgeText(3)).toBe('3') })
})

describe('rows on a turned page', () => {
  it('only as many as fit, so none is cut off below', () => {
    for (const [h, icon] of [[540, 62], [400, 54], [330, 46]]) { const n = rowsThatFit(h, icon); expect(20 + n * (icon + 24) + (n - 1) * 18).toBeLessThanOrEqual(h) }
    expect(rowsThatFit(0, 46)).toBe(2)
  })
})
