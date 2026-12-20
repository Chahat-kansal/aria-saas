// FIX-ROUND-3A Phase 2 — false all-clears and invented weather figures (phone audit 2: N3, N5, N8).
process.env.TZ = 'UTC'
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { stockVerdict, visaInsight, weatherPlaceLabel, briefingStock } from './all-clear-verdict'

const root = join(__dirname, '..', '..', '..')
const code = (p: string) => readFileSync(join(root, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('stockVerdict (N3)', () => {
  it('0 products is not "healthy"', () => expect(stockVerdict(0, 0)).toBe('no-products'))
  it('a failed read is unknown, not "healthy"', () => expect(stockVerdict(null, 0)).toBe('unknown'))
  it('real products, none low → healthy', () => expect(stockVerdict(12, 0)).toBe('healthy'))
  it('any low → low', () => expect(stockVerdict(12, 2)).toBe('low'))
})

describe('visaInsight (N5)', () => {
  it('0 staff → no data, never "compliance is clear"', () => {
    expect(visaInsight({ staffTotal: 0, withVisaDate: 0, expiringSoon: 0 })).toEqual({ kind: 'no_data' })
  })
  it('staff but no visa dates recorded → says it cannot check', () => {
    const v = visaInsight({ staffTotal: 4, withVisaDate: 0, expiringSoon: 0 })
    expect(v.kind).toBe('text')
    expect(v.kind === 'text' && v.text).toMatch(/can't check/)
  })
  it('the quiet case never claims compliance is clear', () => {
    const v = visaInsight({ staffTotal: 4, withVisaDate: 2, expiringSoon: 0 })
    expect(v.kind === 'text' && v.text).not.toMatch(/compliance is clear|all clear/i)
    expect(v.kind === 'text' && v.text).toMatch(/2 of 4 staff have no visa date/)
  })
  it('someone expiring → the model phrases it', () => {
    expect(visaInsight({ staffTotal: 4, withVisaDate: 2, expiringSoon: 1 })).toEqual({ kind: 'llm' })
  })
})

describe('weather card place (N8)', () => {
  it('no coordinates → says it is the Melbourne default', () => expect(weatherPlaceLabel({ hasCoords: false, place: 'Perth, WA' })).toBe('Melbourne (default)'))
  it('coordinates → the venue place', () => expect(weatherPlaceLabel({ hasCoords: true, place: 'Fitzroy, VIC' })).toBe('Fitzroy, VIC'))
})

describe('source rail — the invented figures do not come back', () => {
  it('ProWidgets: no hard-coded foot-traffic % and no literal "— Melbourne" heading', () => {
    const s = code('src/components/dashboard/ProWidgets.tsx')
    expect(s).not.toMatch(/\d+%\s*lower foot traffic/)
    expect(s).not.toMatch(/forecast — Melbourne</)
  })
  it('daily briefing: no hard-coded foot-traffic %', () => {
    expect(code('src/app/api/aria/daily-briefing/route.ts')).not.toMatch(/[+-]\d+% foot traffic/)
  })
  it('RetailDashboard gates "All stock levels healthy" on stockVerdict', () => {
    const s = code('src/components/dashboard/RetailDashboard.tsx')
    expect(s).toMatch(/stockVerdict\(stockProductCount,[^)]*\) === 'healthy' \?\s*\(\s*<p[^>]*>All stock levels healthy/)
  })
  it('page-insight staff branch goes through visaInsight before any model call', () => {
    const s = code('src/app/api/aria/page-insight/route.ts')
    const staff = s.slice(s.indexOf("if (page === 'staff')"), s.indexOf("if (page === 'variance')"))
    expect(staff.indexOf('visaInsight(')).toBeGreaterThan(-1)
    expect(staff.indexOf('visaInsight(')).toBeLessThan(staff.indexOf('callClaude('))
  })
  it('page-insight slow-day strip reads the canonical computeSlowDay', () => {
    const s = code('src/app/api/aria/page-insight/route.ts')
    const sd = s.slice(s.indexOf("if (page === 'slow-day')"))
    expect(sd).toMatch(/computeSlowDay\(/)
    expect(sd).not.toMatch(/neq\('status', 'voided'\)/)
  })
})

// FIX-ROUND-8 P2 (phone audit 6, W3) — daily-briefing "All items well-stocked" / "Low stock items 0" with 0 products.
// MUTATION CHECK: in briefingStock drop `case 'no-products'` (falls to default) → the 0-products test goes red;
// or route 'no-products' to the healthy branch → both 0-products assertions go red.
describe('briefingStock — no "well-stocked" verdict without products (W3)', () => {
  it('0 products → says there are none, tile "—", never "well-stocked"', () => {
    const s = briefingStock(0, 0)
    expect(s.bullet).toMatch(/No products in Aria yet/)
    expect(s.bullet).not.toMatch(/well-stocked/)
    expect(s.tileValue).toBe('—')
    expect(s.tileSub).toBe('No products yet')
  })
  it('products present, none low → the all-clear is earned', () => {
    expect(briefingStock(12, 0)).toEqual({ bullet: 'All items well-stocked', tileValue: '0' })
  })
  it('low items → count and names', () => {
    const s = briefingStock(12, 2, ['Milk', 'Oats', 'Beans'])
    expect(s.bullet).toBe('2 items running low on stock: Milk, Oats')
    expect(s.tileValue).toBe('2')
    expect(s.tileSub).toBe('Milk')
  })
  it('an older snapshot without product_count → no claim either way', () => {
    expect(briefingStock(undefined, 0)).toEqual({ bullet: null, tileValue: '—' })
  })
  it('the page uses it, and the phone layout stacks the History column', () => {
    const p = code('src/app/dashboard/daily-briefing/page.tsx')
    expect(p).toMatch(/briefingStock\(snap\.product_count/)
    expect(p).not.toMatch(/'All items well-stocked'/)
    expect(p).toMatch(/<div className="m-stack" style=\{\{ display: 'flex', minHeight: '100%'/)
    expect(p).toMatch(/className="m-pad" style=\{\{ width: 210/)
  })
  it('sibling: the weekly order says "no products" instead of "well-stocked" when there are none', () => {
    expect(code('src/app/api/aria/weekly-order/route.ts')).toMatch(/\(products \|\| \[\]\)\.length === 0\s*\? 'No products in Aria yet/)
  })
})
