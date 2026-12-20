import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { verticalCopy } from '@/lib/industry/vertical-copy'
import { isPlatformOffered, countryCode } from '@/lib/delivery/platform-availability'
import { sightingsToView } from '@/lib/security/sessions'
import { auDayMonth } from '@/lib/ui/usage-chart'

// FIX-ROUND-5 P6 — phone audit 4 minors (U2–U10, T7) and partly rows (33, 38, 60, N20).
const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8')

describe('U2 Reels — "from your POS data" only when there is POS data', () => {
  it('the ideas route says whether POS data fed the ideas, and the prompt states the empty facts', () => {
    const r = read('src/app/api/reels/ideas/route.ts')
    expect(r).toContain('const has_pos_data = topProducts.length > 0 || recentSalesData.length > 0')
    expect(r).toContain('has_pos_data })')
    expect(r).toContain('this business has no customer reviews recorded')
  })
  it('the page label follows it', () => {
    expect(read('src/app/dashboard/reels/page.tsx')).toContain("ideasFromPos === true ? 'from your POS data'")
  })
})

describe('U3 Studio — no Happy Hour / BBQ prawns on a retail shop', () => {
  it('retail gets a shop template and placeholder; café/restaurant keep theirs', () => {
    expect(verticalCopy('retail').studioPromoLabel).toBe('Flash Sale')
    expect(verticalCopy('retail').studioImagePlaceholder).not.toMatch(/BBQ|prawn|menu/i)
    expect(verticalCopy('cafe').studioPromoLabel).toBe('Happy Hour')
    expect(verticalCopy('restaurant').studioImagePlaceholder).toMatch(/BBQ/)
  })
  it('the Studio page renders them through vertical-copy', () => {
    const s = read('src/app/dashboard/studio/page.tsx')
    expect(s).toContain('placeholder={vcStudio.studioImagePlaceholder}')
    expect(s).toContain('{templates.map(t=>')
    expect(s).not.toContain('placeholder="e.g. Weekend BBQ special')
  })
})

describe('U4 Delivery — Deliveroo not offered in Australia (code kept)', () => {
  it('AU (or unset) hides it; elsewhere and already-connected keep it', () => {
    expect(countryCode(null)).toBe('AU')
    expect(isPlatformOffered('deliveroo', 'AU')).toBe(false)
    expect(isPlatformOffered('deliveroo', 'Australia')).toBe(false)
    expect(isPlatformOffered('deliveroo', null)).toBe(false)
    expect(isPlatformOffered('deliveroo', 'GB')).toBe(true)
    expect(isPlatformOffered('deliveroo', 'AU', true)).toBe(true)
    expect(isPlatformOffered('uber_eats', 'AU')).toBe(true)
  })
  it('the page offers the filtered list in all three places; the platform entry still exists', () => {
    const s = read('src/app/dashboard/delivery/page.tsx')
    expect(s).toContain("{ key: 'deliveroo', label: 'Deliveroo'")
    expect((s.match(/offered\./g) ?? []).length).toBeGreaterThanOrEqual(3)
    expect(s).not.toContain('{PLATFORMS.map(p =>')
  })
})

describe('U5–U7, U10 — honest empty states', () => {
  it('U5 /pos avg basket is — with no transactions', () => {
    expect(read('src/app/pos/page.tsx')).toContain("value: txCount > 0 ? `A$${avgBasket.toFixed(2)}` : '—'")
  })
  it('U6 terminal empty state says Products and links there', () => {
    const s = read('src/components/terminal/layouts/EmptyLayoutState.tsx')
    expect(s).not.toMatch(/in Inventory/)
    expect(s).toContain('href="/pos/products"')
  })
  it('U7 profit leaks does not call an empty period "stable"', () => {
    expect(read('src/app/dashboard/profit-leaks/page.tsx')).toContain('{trend !== null && !(trend === 0 && salesCount30 === 0) && (')
  })
  it('U10 Revenue Council subtitle drops "every morning" when the plan is not scheduled', () => {
    expect(read('src/app/dashboard/agents/page.tsx')).toContain("{council?.scheduled === false ? 'All your AI agents, coordinated.' :")
  })
})

describe('U8 devices — the device in use is marked and seen now', () => {
  const rows = [
    { created_at: '2026-12-19T07:41:00Z', metadata: { device_key: 'ios-safari', location_key: 'VIC|AU', device: { os: 'iOS', browser: 'Safari', kind: 'mobile' } }, ip_address: null },
    { created_at: '2026-12-10T01:00:00Z', metadata: { device_key: 'mac-chrome', location_key: 'VIC|AU' }, ip_address: null },
  ]
  it('matching keys → current=true, last_active=now; others untouched', () => {
    const now = new Date('2026-12-20T05:00:00Z')
    const v = sightingsToView(rows, { device_key: 'ios-safari', location_key: 'VIC|AU' }, now)
    expect(v[0]).toMatchObject({ current: true, last_active: '2026-12-20T05:00:00.000Z' })
    expect(v[1]).toMatchObject({ current: false, last_active: '2026-12-10T01:00:00Z' })
  })
  it('without the current keys nothing changes (old behaviour)', () => {
    expect(sightingsToView(rows).every(d => !d.current)).toBe(true)
  })
  it('the route passes the request\'s own keys', () => {
    expect(read('src/app/api/account/security/sessions/route.ts')).toContain("sightingsToView((rows ?? []) as SightingRow[], current)")
  })
})

describe('U9 — chart dates day-month', () => {
  it('MM-DD and YYYY-MM-DD → D/M; anything else unchanged', () => {
    expect(auDayMonth('12-15')).toBe('15/12')
    expect(auDayMonth('2026-12-07')).toBe('7/12')
    expect(auDayMonth('Mon')).toBe('Mon')
    expect(auDayMonth(undefined)).toBe('')
  })
  it('AI usage axis, tooltip and text list, and Community range use it', () => {
    const a = read('src/app/dashboard/settings/ai-usage/page.tsx')
    expect(a).toContain('tickFormatter={v => auDayMonth(String(v))}')
    expect(a).toContain('labelFormatter={l => auDayMonth(String(l))}')
    expect(a).toContain('${auDayMonth(d.date)}: ${fmt(d.cents)}')
    expect(read('src/app/dashboard/community/CommunityAnalytics.tsx')).not.toContain('.date.slice(5)')
  })
})

describe('T7 ⌘K — pages before past threads', () => {
  it('page/action results precede thread rows in the list Enter acts on', () => {
    const s = read('src/components/aria/AriaCommandBar.tsx')
    const items = s.slice(s.indexOf('const items: Result[] = ['))
    expect(items.indexOf("...results.filter(r => r.type !== 'answer'),")).toBeLessThan(items.indexOf('...threadRows,'))
  })
})

describe('partly rows 33, 38, 60, N20', () => {
  it('33 Kounta says it cannot be connected yet and points at CSV', () => {
    const s = read('src/app/dashboard/integrations/page.tsx')
    expect(s).not.toContain("'Coming soon'")
    expect(s).toContain('bring your products in with the CSV import below')
  })
  it('38 Marketer empty states no longer claim to read real stock', () => {
    expect(read('src/app/dashboard/community/marketer/page.tsx')).not.toContain('reads your real stock')
    expect(read('src/app/dashboard/community/page.tsx')).not.toContain('reads your real stock')
  })
  it('60 booking slug is marked optional for a shop (nothing removed)', () => {
    expect(verticalCopy('retail').bookingSlugLabel).toMatch(/only if you take bookings/)
    expect(read('src/app/dashboard/settings/business/page.tsx')).toContain('{vcBiz.bookingSlugLabel}')
    expect(read('src/app/dashboard/share/page.tsx')).toContain('set: vcShare.hubBookingSetText')
  })
  it('N20 named buttons use the forest/sage palette', () => {
    expect(read('src/app/pos/(fullscreen)/terminal/page.tsx')).not.toContain("background: '#d9f54e', color: '#0a0a0a', fontSize: 13, fontWeight: 800")
    expect(read('src/app/dashboard/cash-flow/page.tsx')).not.toContain("color: '#60A5FA', textDecoration: 'none', padding: '6px 14px'")
    expect(read('src/app/dashboard/winback/page.tsx')).not.toMatch(/#8B5CF6|rgba\(139,92,246,/)
    expect(read('src/app/dashboard/community/marketer/page.tsx')).not.toContain("violet: '#A78BFA'")
  })
})
