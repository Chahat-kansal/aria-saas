import { describe, it, expect } from 'vitest'
import { priceRoster, type DraftShift } from './roster-price'
import { awardFloorCents, awardKindFor, checkUnderpays, paidHourlyCents } from './roster-underpay'

const shift = (id: string, date: string, start: string, end: string, cost = 0): DraftShift => ({
  id, staff_member_id: 'sam', staff_name: 'Sam', start_time: date + 'T' + start + ':00', end_time: date + 'T' + end + ':00', break_minutes: 0, cost_cents: cost,
})

describe('MB1 P3 underpays-nobody check', () => {
  it('a Sunday shift carried at the weekday rate is flagged "check"', () => {
    // Copy-last-week / templates carry cost_cents across: 8h × $25 with no Sunday loading.
    const draft = [shift('sun', '2027-01-10', '08:00', '16:00', 8 * 2500)]
    const priced = priceRoster(draft, [], { sun: 2500 })
    const [c] = checkUnderpays(draft, priced, {}, 'hospitality')
    expect(c.day_type).toBe('sunday')
    expect(c.paid_hourly_cents).toBe(2500)
    expect(c.floor_hourly_cents).toBe(Math.round(23.23 * 1.75 * 100))
    expect(c.status).toBe('check')
    expect(c.reasons[0]).toContain('Sunday')
  })

  it('the same weekday shift at the same rate is ok', () => {
    const draft = [shift('mon', '2027-01-04', '08:00', '16:00', 8 * 2500)]
    const [c] = checkUnderpays(draft, priceRoster(draft, [], { mon: 2500 }), {}, 'hospitality')
    expect(c.status).toBe('ok')
  })

  it('an unsaved Sunday edit is priced by roster.ts (Sunday loading applied) and passes', () => {
    // FIX-MONEY-1 P2 — was priced without an award (roster.ts's own Sunday 2.00 → $50/h). The
    // roster now prices under the business's award from award-rates.ts, the same table this check
    // reads: hospitality Sunday 1.75 → $43.75/h, above the hospitality Sunday floor.
    const draft = [shift('sun', '2027-01-10', '08:00', '16:00', 0)]
    // FIX-MONEY-1 P8 — priced by the verified engine (hospitality, casual): the stored $25 is below the
    // award minimum ($25.74 × 175% casual Sunday = $45.045/h), so the roster prices at the floor and
    // the shift is ok against the (legacy, lower) table this check compares with.
    const [c] = checkUnderpays(draft, priceRoster(draft, [], { sun: 2500 }, [], { award: 'hospitality', state: 'VIC', awards: ['hospitality'] }, { sam: 'casual' }), {}, 'hospitality')
    expect(c.paid_hourly_cents).toBe(Math.round(2574 * 1.75))
    expect(c.status).toBe('ok')
  })

  it('below the weekend rate on file → check, even when above the award floor', () => {
    const draft = [shift('sat', '2027-01-09', '08:00', '16:00', 8 * 3200)]
    const [c] = checkUnderpays(draft, priceRoster(draft, [], { sat: 3200 }),
      { sam: [{ rate_type: 'weekend', hourly_rate_cents: 3600, applies_to_days: null }] }, 'retail')
    expect(c.status).toBe('check')
    expect(c.reasons.some(r => r.includes('rate on file is $36.00'))).toBe(true)
  })

  it('unknown pay is "unknown", never "ok"', () => {
    const draft = [shift('x', '2027-01-04', '08:00', '16:00', 0)]
    const [c] = checkUnderpays(draft, priceRoster(draft, [], { x: null }), {}, 'retail')
    expect(c.status).toBe('unknown')
    expect(c.paid_hourly_cents).toBeNull()
  })

  it('overtime premium does not hide an underpaid base', () => {
    // FIX-MONEY-1 P8 — pinned to a VIC retail full-time context at a rate above the award minimum
    // (the engine floors $20/h to $27.81, which would no longer be this test's subject).
    const s = shift('ot', '2027-01-05', '06:00', '16:00')
    const p = priceRoster([s], [], { ot: 3000 }, [], { award: 'retail', state: 'VIC', awards: ['retail'] }, { sam: 'full_time' }).shifts[0]
    expect(paidHourlyCents(p.cost_cents as number, p)).toBe(3000)
  })

  it('never claims compliance and maps venues to an award', () => {
    const draft = [shift('sun', '2027-01-10', '08:00', '16:00', 8 * 2500)]
    const text = JSON.stringify(checkUnderpays(draft, priceRoster(draft, [], { sun: 2500 }), {}, 'retail'))
    expect(text).not.toMatch(/complian/i)
    expect(awardKindFor('cafe')).toBe('hospitality')
    expect(awardKindFor('liquor')).toBe('retail')
    expect(awardFloorCents('retail', 'weekday')).toBe(2323)
  })
})

describe('MB1 P3 card section', () => {
  it('render check: flagged shift appears as "Check" with the disclaimer', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { buildPayChecks, buildPriceCard } = await import('./roster-price-card')
    const { RosterPriceCardView } = await import('@/components/staff/roster-price-card-view')
    const draft = [shift('sun', '2027-01-10', '08:00', '16:00', 8 * 2500)]
    const priced = priceRoster(draft, [], { sun: 2500 })
    const card = buildPriceCard(priced, '2027-01-04', '2027-01-03T23:00:00.000Z')
    card.pay_checks = buildPayChecks(checkUnderpays(draft, priced, {}, 'hospitality'), 'hospitality')
    const html = renderToStaticMarkup(createElement(RosterPriceCardView, { card }))
    expect(html).toContain('1 shift to check')
    expect(html).toContain('Check · Sam · 2027-01-10')
    expect(html).toContain('not an award-compliance check')
    expect(html).not.toMatch(/undefined|NaN|\[object/)
  })
})
