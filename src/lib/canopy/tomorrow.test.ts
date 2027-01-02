import { describe, expect, it } from 'vitest'
import { labelFor, nextDelivery, nextTradingDay, orderTotal, span, whyOrder, yesWords } from './tomorrow-plan'

describe('CANOPY-TOMORROW-1 · the next day, ready for one yes', () => {
  it('skips the days the shop is closed, and never loops when it is closed all week', () => {
    expect(nextTradingDay('2027-01-03', [0])).toEqual({ date: '2027-01-04', skipped: true }); expect(nextTradingDay('2027-01-04', [0])).toEqual({ date: '2027-01-04', skipped: false })
    expect(nextTradingDay('2027-01-04', [0, 1, 2, 3, 4, 5, 6])).toEqual({ date: '2027-01-04', skipped: false })
    expect([labelFor('2027-01-03', '2027-01-02'), labelFor('2027-01-04', '2027-01-02'), labelFor('2027-01-02', '2027-01-02')]).toEqual(['tomorrow', 'Monday', 'today'])
  })
  it('a supplier’s days count from Monday as 0, and no days on file says nothing', () => {
    expect(nextDelivery([1, 4], '2027-01-02')).toBe('Tuesday'); expect(nextDelivery([6], '2027-01-02')).toBe('tomorrow'); expect(nextDelivery([5], '2027-01-02')).toBe('Saturday'); expect(nextDelivery([], '2027-01-02')).toBeNull()
  })
  it('the reason is what is left and what it sells, and says when that is a guess', () => {
    expect(whyOrder({ on_hand: 2, per_day: 5.25, sure: true })).toBe('2 left, sells about 5.3 a day'); expect(whyOrder({ on_hand: -1, per_day: 0.3, sure: false })).toBe('None left, sells about 2.1 a week, from only a few sales')
  })
  it('an unknown price is counted, never added as nothing', () => {
    expect(orderTotal([{ qty: 3, cost: 1.15 }, { qty: 2, cost: null }, { qty: 0, cost: 9 }])).toEqual({ total: 3.45, unknown: 1 })
  })
  it('the button says exactly what it will do', () => {
    expect(yesWords({ orders: 2, ring: 0, total: 184.5, unknown: 0, people: 1 })).toBe('Yes, send 2 orders ($184.50) and put 1 person on')
    expect(yesWords({ orders: 1, ring: 1, total: 20, unknown: 1, people: 2 })).toBe('Yes, send 1 order, write up 1 to ring through ($20.00 and some with no price on file) and put 2 people on')
    expect(yesWords({ orders: 1, ring: 0, total: 0, unknown: 2, people: 0 })).toBe('Yes, send 1 order (no prices on file)'); expect(yesWords({ orders: 0, ring: 0, total: 0, unknown: 0, people: 0 })).toBeNull()
  })
  it('times read like a person says them', () => expect(span('2027-01-03T07:00', '2027-01-03T15:30')).toBe('7 am to 3:30 pm'))
})
