/** POS-1 — offers and scheduled prices run on the venue's clock. MUTATION CHECKS: RUN-POS-1.md. */
import { beforeEach, describe, expect, it } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
import { inWindow, venueClock } from './venue-clock'
import { applyDuePrices } from './due-prices'
import { calculateApplicableDiscounts } from './discount-engine'
import { cartItem, promo } from './__fixtures__/cart'

const MEL = 'Australia/Melbourne'
describe('the clock on the wall', () => {
  it.each([
    ['2026-12-23T06:30:00Z', MEL, '17:30', 3], ['2026-07-01T07:30:00Z', MEL, '17:30', 3], // summer and winter
    ['2026-12-23T06:30:00Z', 'Australia/Perth', '14:30', 3], ['2026-12-22T13:05:00Z', MEL, '00:05', 3], // just after midnight, never 24:05
    ['2026-10-03T15:59:00Z', MEL, '01:59', 0], ['2026-10-03T16:00:00Z', MEL, '03:00', 0], // daylight saving starts: 2am does not exist
    ['2027-04-03T15:30:00Z', MEL, '02:30', 0], ['2027-04-03T16:30:00Z', MEL, '02:30', 0], // and ends: 2.30am happens twice
  ])('%s in %s is %s', (at, tz, hhmm, dow) => { expect(venueClock(tz, new Date(at))).toMatchObject({ hhmm, dow }) })
  it('stops at the end minute; a window over midnight belongs to the day it started', () => {
    const c = (dow: number, hour: number, minute = 0) => ({ dow, hour, minute })
    expect([inWindow(c(3, 17), [3], '17:00', '19:00'), inWindow(c(3, 18, 59), [3], '17:00', '19:00'), inWindow(c(3, 19), [3], '17:00', '19:00')]).toEqual([true, true, false])
    expect([inWindow(c(5, 23), [5], '22:00', '02:00'), inWindow(c(6, 1), [5], '22:00', '02:00'), inWindow(c(5, 1), [5], '22:00', '02:00'), inWindow(c(6, 23), [5], '22:00', '02:00')]).toEqual([true, true, false, false])
  })
})
describe('happy hour', () => {
  const on = (at: string, over = {}, timezone: string | null = MEL) => calculateApplicableDiscounts([cartItem({ unit_price: 100 })], [promo({ promotion_type: 'happy_hour', discount_percent: 20, active_days: [1, 2, 3, 4, 5], active_hour_start: 17, active_hour_end: 19, ...over })], { now: new Date(at), timezone }).auto.length === 1
  it('is on at 5.30pm in the shop, not at 5.30pm UTC', () => { expect([on('2026-12-23T06:30:00Z'), on('2026-12-23T17:30:00Z'), on('2026-12-23T06:30:00Z', {}, 'Australia/Perth')]).toEqual([true, false, false]) })
  it('takes the day from the shop too: Friday 5.30pm is on, Sunday is not', () => { expect([on('2026-12-25T06:30:00Z'), on('2026-12-27T06:30:00Z')]).toEqual([true, false]) })
  it('0 to 23 is all day, past 11pm as well', () => { expect(on('2026-12-23T12:30:00Z', { active_hour_start: 0, active_hour_end: 23 })).toBe(true) })
})
describe('prices set for later', () => {
  let db: MemoryDb
  const price = () => Number(db.tables.pos_products[0].price)
  const run = (at: string) => applyDuePrices(db.client as never, new Date(at))
  beforeEach(() => {
    db = memoryDb({ businesses: [{ id: 'b1', timezone: MEL }], pos_products: [{ id: 'p1', business_id: 'b1', price: 10 }],
      scheduled_price_changes: [{ id: 't1', business_id: 'b1', product_id: 'p1', is_active: true, original_price: 9, timed_price: 7, days_of_week: [3], start_time: '17:00:00', end_time: '19:00:00' }] })
  })
  it('a timed price comes on, stays on, and goes back to the price it replaced, not an old one', async () => {
    await run('2026-12-23T05:55:00Z'); expect(price()).toBe(10)
    await run('2026-12-23T06:00:00Z'); expect(price()).toBe(7)
    await run('2026-12-23T07:55:00Z'); expect(price()).toBe(7)
    await run('2026-12-23T08:00:00Z'); expect(price()).toBe(10)
  })
  it('a price change during happy hour waits underneath and is there afterwards', async () => {
    await run('2026-12-23T06:00:00Z')
    db.tables.pos_future_prices = [{ id: 'f1', business_id: 'b1', product_id: 'p1', new_price: 12, effective_date: '2026-12-23', applied: false }]
    expect(await run('2026-12-23T06:05:00Z')).toMatchObject({ changed: 1, errors: [] }); expect(price()).toBe(7)
    await run('2026-12-23T08:00:00Z'); expect(price()).toBe(12)
  })
  it('a future price starts on the venue\'s date, not UTC\'s, and once', async () => {
    db.tables.scheduled_price_changes = []; db.tables.pos_future_prices = [{ id: 'f1', business_id: 'b1', product_id: 'p1', new_price: 12, effective_date: '2026-12-24', applied: false }]
    await run('2026-12-23T12:55:00Z'); expect(price()).toBe(10)
    await run('2026-12-23T13:00:00Z'); expect(price()).toBe(12) // midnight in Melbourne, still the 23rd in UTC
    db.tables.pos_products[0].price = 15; await run('2026-12-23T14:00:00Z'); expect(price()).toBe(15)
  })
  it('a one-off change ends when it says, back to the old price', async () => {
    db.tables.scheduled_price_changes = []
    db.tables.pos_scheduled_price_changes = [{ id: 's1', business_id: 'b1', product_id: 'p1', new_price: 8, effective_date: '2026-12-23', status: 'scheduled', ends_at: '2026-12-26T00:00:00.000Z' }]
    await run('2026-12-23T01:00:00Z'); expect(price()).toBe(8)
    await run('2026-12-26T00:00:00Z'); expect(price()).toBe(10); expect(db.tables.pos_scheduled_price_changes[0].status).toBe('completed')
  })
  it('a price that could not be written is reported and tried again', async () => {
    db.failNext['pos_products.update'] = 'boom'
    expect((await run('2026-12-23T06:00:00Z')).errors).toEqual(['changing p1: boom']); expect(price()).toBe(10)
    await run('2026-12-23T06:05:00Z'); expect(price()).toBe(7)
  })
})
