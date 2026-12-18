import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { isReceipt } from '@/lib/aria/figure-receipt'
import { priceRoster, type DraftShift, type ForecastHourRow } from './roster-price'
import { allFigures, buildPriceCard } from './roster-price-card'
import { RosterPriceCardView } from '@/components/staff/roster-price-card-view'

const shift = (id: string, staff: string, date: string, start: string, end: string): DraftShift => ({
  id, staff_member_id: staff, staff_name: staff, start_time: date + 'T' + start + ':00', end_time: date + 'T' + end + ':00', break_minutes: 0,
})
const draft = [
  shift('a', 'Ann', '2027-01-07', '06:00', '16:00'),
  shift('b', 'Ben', '2027-01-07', '09:00', '15:00'),
  shift('c', 'Cat', '2027-01-10', '08:00', '14:00'),
]
const forecast: ForecastHourRow[] = ['2027-01-07', '2027-01-10'].flatMap(d =>
  Array.from({ length: 10 }, (_, i) => ({ forecast_date: d, hour_of_day: 7 + i, adjusted_predicted_revenue: 120, optimal_labour_cost: 25 })))
const AT = '2027-01-03T23:00:00.000Z'

describe('MB1 P2 publish-moment card', () => {
  it('every figure that shows a number carries a TRUST-1 receipt (untraced-figure test)', () => {
    const card = buildPriceCard(priceRoster(draft, forecast, { a: 3000, b: 2500, c: 2800 }), '2027-01-04', AT)
    const figs = allFigures(card)
    const shown = figs.filter(f => f.value != null)
    expect(shown.length).toBe(8) // 5 headline + 3 costliest
    for (const f of shown) {
      expect(isReceipt(f.receipt), f.key + ' is untraced').toBe(true)
      expect(f.receipt!.window).toBeTruthy()
    }
    expect(figs.find(f => f.key === 'overtime_hours')!.display).toBe('2.0h')
  })

  it('unknown rate and missing forecast render "unknown" with a reason — never $0 or 0%', () => {
    const card = buildPriceCard(priceRoster(draft, [], { a: 3000, b: null, c: 2800 }), '2027-01-04', AT)
    const by = (k: string) => card.headline.find(f => f.key === k)!
    expect(by('wage_cost').display).toBe('unknown')
    expect(by('wage_cost').note).toContain('1 shift has no pay rate on file')
    expect(by('wage_cost').note).toContain('$')
    expect(by('labour_pct').display).toBe('unknown')
    expect(by('forecast_sales').note).toBe('no sales forecast for these days yet')
    for (const f of allFigures(card)) {
      expect(f.display).not.toMatch(/^\$0\.00$|^0\.0%$/)
      if (f.value == null) expect(f.receipt).toBeNull()
    }
  })

  it('render check: the view shows the figures, receipts and the advisory line, and no sentinels', () => {
    const card = buildPriceCard(priceRoster(draft, forecast, { a: 3000, b: null, c: 2800 }), '2027-01-04', AT)
    const html = renderToStaticMarkup(createElement(RosterPriceCardView, { card }))
    expect(html).toContain('Before you publish')
    expect(html).toContain('Publishing is not blocked')
    expect(html).toContain('data-receipt-source')
    expect(html).toContain('unknown')
    expect(html).toContain('Costliest shifts')
    expect(html).toContain('overtime')
    expect(html).not.toMatch(/undefined|NaN|null|\[object/)
  })
})
