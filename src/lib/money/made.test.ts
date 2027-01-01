import { describe, expect, it } from 'vitest'
import { cashDays, dayEndsAfterMidnight, fixedCosts, madeIn, safeToSpend, tradingDays, type MoneyInput, type MoneySale } from './made'
import { addDaysYmd, toAESTStart } from '@/lib/date-au'

const TZ = 'Australia/Melbourne', DAY = '2026-12-18' // a Friday
const at = (ymd: string, hhmm: string, over = 0) => Date.parse(toAESTStart(ymd, TZ)) + (+hhmm.slice(0, 2) * 60 + +hhmm.slice(3)) * 60_000 + over
const sale = (id: string, total: number, when: number, more: Partial<MoneySale> = {}): MoneySale => ({ id, total, tax: total / 11, at: when, outlet_id: 'A', refund: false, card: 0, ...more })
function input(more: Partial<MoneyInput> = {}, over = 0): MoneyInput {
  return {
    sales: [sale('s1', 1100, at(DAY, '10:00'))], items: [{ sale_id: 's1', product_id: 'p', name: 'Coffee', quantity: 100, unit_cost: 3 }],
    work: [{ name: 'Mia', outlet_id: 'A', start: at(DAY, '08:00'), end: at(DAY, '16:00'), cents: 24000, super_pct: 12, from: 'clock' }],
    fixed: { rows: [{ label: 'Rent', monthly: 2700 }], blank: [], counted: [] }, shut: [1], card_fee_pct: 0, has_staff: true,
    bounds: d => ({ from: at(d, '00:00', over), to: at(addDaysYmd(d, 1), '00:00', over) }), now: at(DAY, '23:00'), ...more,
  }
}
const line = (m: ReturnType<typeof madeIn>, k: string) => m.lines.find(l => l.key === k)?.amount

describe('made today', () => {
  it('takes off GST, goods, wages, super and the day’s share of rent', () => {
    const m = madeIn(input(), 'today', 'Today', DAY, DAY)
    expect(tradingDays(DAY, [1])).toBe(27) // December 2026 has four Mondays
    expect([line(m, 'sales'), line(m, 'gst'), line(m, 'goods'), line(m, 'wages'), line(m, 'super'), line(m, 'fixed')]).toEqual([1100, -100, -300, -240, -28.8, -100])
    expect(m.made).toBe(331.2); expect(m.headline).toBe('$331.20'); expect(m.certain).toBe('exact')
    expect(m.lines.reduce((t, l) => t + Math.round((l.amount ?? 0) * 100), 0)).toBe(33120)
  })
  it('a missing cost is named, never guessed: at most, or not known', () => {
    const items = [...input().items, { sale_id: 's1', product_id: 'q', name: 'Cake', quantity: 1, unit_cost: null }]
    expect(madeIn(input({ items }), 't', 'T', DAY, DAY)).toMatchObject({ certain: 'at_most', headline: 'At most $331.20' })
    expect(madeIn(input({ items: [{ sale_id: 's1', product_id: 'p', name: 'Milk', quantity: 1, unit_cost: 24, paid: 3 }] }), 't', 'T', DAY, DAY).notes.join()).toContain('Milk costs more than it sold for')
    const none = madeIn(input({ items: Array.from({ length: 12 }, (_, i) => ({ sale_id: 's1', product_id: 'x' + i, name: 'Item ' + i, quantity: 1, unit_cost: null })) }), 't', 'T', DAY, DAY)
    expect(none).toMatchObject({ made: null, headline: 'Not known yet: 12 items have no cost' }); expect(none.missing[0].fix?.href).toContain('/dashboard/inventory')
    expect(madeIn(input({ fixed: { rows: [], blank: ['Rent'], counted: [] } }), 't', 'T', DAY, DAY).headline).toBe('At most $431.20')
    expect(madeIn(input({ card_fee_pct: null, sales: [sale('s1', 1100, at(DAY, '10:00'), { card: 1100 })] }), 't', 'T', DAY, DAY).certain).toBe('at_most')
    expect(madeIn(input({ items, fixed: { rows: [{ label: 'Rent', monthly: 27000 }], blank: [], counted: [] } }), 't', 'T', DAY, DAY).headline).toBe('Lost at least $568.80')
    expect(madeIn(input({ work: [] }), 't', 'T', DAY, DAY).headline).toBe('Not known yet: nobody clocked in')
    expect(madeIn(input({ work: [], has_staff: false }), 't', 'T', DAY, DAY).certain).toBe('exact')
    expect(madeIn(input({ work: [...input().work, { ...input().work[0], name: 'Sam', stuck: true, cents: 99999 }] }), 't', 'T', DAY, DAY)).toMatchObject({ certain: 'at_most', made: 331.2 })
  })
  it('a kept deposit is its own line on the day it was kept: not in sales, once, and GST on it is said, not guessed', () => {
    const kept = [{ at: at(DAY, '12:00'), cents: 4000 }, { at: at(addDaysYmd(DAY, -1), '12:00'), cents: 9900 }], m = madeIn(input({ kept }), 't', 'T', DAY, DAY)
    expect([m.takings, m.transactions, line(m, 'sales'), line(m, 'kept'), m.made, m.certain]).toEqual([1100, 1, 1100, 40, 371.2, 'at_most']); expect(m.missing.map(x => x.says).join()).toContain('Ask your accountant')
    expect(line(madeIn(input({ kept }), 't', 'T', DAY, DAY, 'A'), 'kept')).toBeUndefined(); expect(line(madeIn(input(), 't', 'T', DAY, DAY), 'kept')).toBeUndefined()
  })
  it('a refund comes off on the day it was given, with its GST and the goods put back', () => {
    const sales = [...input().sales, { ...sale('r', -110, at(DAY, '12:00'), { refund: true }), tax: -10 }]
    const m = madeIn(input({ sales, items: [...input().items, { sale_id: 'r', product_id: 'p', name: 'Coffee', quantity: -10, unit_cost: 3 }] }), 't', 'T', DAY, DAY)
    expect(m.takings).toBe(1100); expect(line(m, 'refunds')).toBe(-110); expect(line(m, 'gst')).toBe(-90); expect(line(m, 'goods')).toBe(-270); expect(m.made).toBe(261.2)
    expect(madeIn(input({ sales: [...input().sales, sale('r', -110, at(DAY, '12:00'), { refund: true, tax: null })] }), 't', 'T', DAY, DAY).headline).toBe('At least $221.20')
  })
  it('a shift over midnight is shared between the days, and the two days add up to the week', () => {
    const night = input({ work: [{ name: 'Mia', outlet_id: 'A', start: at(DAY, '20:00'), end: at(DAY, '28:00'), cents: 24000, super_pct: 0, from: 'clock' }], now: at(DAY, '40:00') }), next = addDaysYmd(DAY, 1)
    const a = madeIn(night, 'a', 'A', DAY, DAY), b = madeIn(night, 'b', 'B', next, next), both = madeIn(night, 'w', 'W', DAY, next)
    expect([line(a, 'wages'), line(b, 'wages')]).toEqual([-120, -120]); expect(both.made).toBeCloseTo(a.made! + b.made!, 2)
  })
  it('opening hours past midnight keep a 1 am sale with its night', () => {
    const over = dayEndsAfterMidnight([{ open_time: '17:00', close_time: '02:00', is_closed: false }, { open_time: '09:00', close_time: '17:00', is_closed: false }])
    expect(over).toBe(120); expect(dayEndsAfterMidnight([{ open_time: '07:00', close_time: '15:00', is_closed: false }])).toBe(0)
    const sales = [...input().sales, sale('late', 220, at(DAY, '25:00'))], now = at(DAY, '30:00')
    expect(madeIn(input({ sales, now }, over * 60_000), 't', 'T', DAY, DAY).takings).toBe(1320); expect(madeIn(input({ sales, now }), 't', 'T', DAY, DAY).takings).toBe(1100)
  })
  it('two shops: each has its own, nothing twice, and the whole is the shops plus what has no shop', () => {
    const x = input({ sales: [...input().sales, sale('b', 550, at(DAY, '11:00'), { outlet_id: 'B' }), sale('n', 55, at(DAY, '11:00'), { outlet_id: null })], items: [...input().items, { sale_id: 'b', product_id: 'p', name: 'Coffee', quantity: 10, unit_cost: 4 }, { sale_id: 'n', product_id: 'p', name: 'Coffee', quantity: 1, unit_cost: 3 }] })
    const parts = ['A', 'B', null].map(o => madeIn(x, 'shop', 's', DAY, DAY, o)), all = madeIn(x, 't', 'T', DAY, DAY)
    expect(parts.map(p => p.takings)).toEqual([1100, 550, 55]); expect(all.takings).toBe(1705)
    expect(parts.reduce((t, p) => t + p.made!, 0) - 100).toBeCloseTo(all.made!, 2)
  })
  it('reads the monthly list: not wages or stock twice, not receipts or dated bills', () => {
    expect(fixedCosts([{ label: 'Rent', amount: 2700 }, { label: 'Wages', amount: 9000 }, { label: 'COGS (auto)', amount: 0 }, { label: 'Utilities', amount: 0 }, { label: 'Officeworks', amount: 88, created_at: '2026-12-01T00:00:00+00:00' }, { label: 'Plumber', amount: 300, expense_date: '2026-12-02' }]))
      .toEqual({ rows: [{ label: 'Rent', monthly: 2700 }], blank: ['Utilities'], counted: ['Wages'] })
  })
  it('cash days and safe to spend need a balance, and say when they are a ceiling', () => {
    const week = madeIn(input(), 'w', 'W', addDaysYmd(DAY, -6), DAY), parts = { bills_due: 500, bills_count: 1, bills_no_date: 0, super_aside: 100, super_unknown: [], wages_unpaid: 200, hours_unpriced: 0, pay_approved_unpaid: 0 }
    expect(cashDays(null, week).days).toBeNull(); expect(safeToSpend(null, parts).amount).toBeNull()
    // Six trading days of rent, one day of goods and pay: 600 + 568.80 over 7.
    expect(cashDays({ balance: 1000, as_of: null, from: 'typed' }, week)).toMatchObject({ per_day: 166.97, days: 5, at_most: false })
    expect(safeToSpend({ balance: 1000, as_of: null, from: 'bank' }, parts)).toMatchObject({ amount: 200, at_most: false })
    expect(safeToSpend({ balance: 1000, as_of: null, from: 'bank' }, { ...parts, super_unknown: ['Mia'] }).at_most).toBe(true)
  })
})
