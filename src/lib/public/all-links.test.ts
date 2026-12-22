import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { venueLinks, type LinkFacts } from './all-links'

const f: LinkFacts = { businessId: 'ff5055a0-c351-4ada-817a-1804961035f3', slug: 'sip-ff5055', bookingSlug: null, bookingsEnabled: true, orderingEnabled: true, storeSlug: null, enrolOpen: true, outlets: [{ id: 'o1', name: 'Global' }, { id: 'o2', name: 'Southbank' }] }
const by = (x: LinkFacts) => Object.fromEntries(venueLinks(x).map(l => [l.key, l]))

describe('venueLinks', () => {
  it('uses the www address and the right slug everywhere', () => {
    for (const l of venueLinks(f)) expect(l.url).toMatch(/^https:\/\/www\.ariaos\.site\/[a-z]/)
    expect(by(f).menu.url).toBe('https://www.ariaos.site/menu/sip-ff5055')
    expect(by({ ...f, storeSlug: 'sip', bookingSlug: 'sip-book' })).toMatchObject({ store: { url: 'https://www.ariaos.site/store/sip' }, book: { url: 'https://www.ariaos.site/book/sip-book' } })
    expect(by(f)['pickup-o2'].title).toBe('Pickup screen, Southbank')
  })
  it('every link opens a page that exists, and every fix link too', () => {
    const page = (p: string) => ['src/app' + p, 'src/app' + p.replace(/^\/([a-z-]+)\/[^/]+$/, '/$1/[slug]'), 'src/app' + p.replace(/^\/([a-z-]+)\/[^/]+$/, '/$1/[business_id]'), 'src/app' + p.replace(/^\/([a-z-]+)\/[^/]+$/, '/$1/[outlet_id]'), 'src/app' + p.replace(/^\/[^/]+$/, '/[slug]')].some(d => existsSync(d + '/page.tsx'))
    for (const l of venueLinks({ ...f, orderingEnabled: false, bookingsEnabled: false, enrolOpen: false })) {
      expect(page(new URL(l.url).pathname), l.url).toBe(true)
      if (l.off) expect(page(l.off.href), l.off.href).toBe(true)
    }
  })
  it('says what is off instead of handing out a dead link quietly', () => {
    const off = by({ ...f, orderingEnabled: false, bookingsEnabled: false, enrolOpen: false })
    expect([off.menu, off.store, off.book, off.loyalty].every(l => l.off)).toBe(true)
    expect(venueLinks(f).every(l => l.off === null)).toBe(true)
  })
})
