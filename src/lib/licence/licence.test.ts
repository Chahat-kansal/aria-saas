import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { alcoholStop, is18Plus, isAlcohol, outsideHours, readAlcoholHours, rememberAlcoholHours } from './alcohol'
import { is18, mayComplete, postcodeOf } from './age'
import { needsYou, paperState } from './papers'
import { verifyOrder } from '@/lib/ordering/verify-order'

// M222, M224, M277. Broken on purpose, each red: outsideHours forgetting last night's hours; alcoholStop returning a stop
// with no hours set; the order route's age question taken out; mayComplete always null; a lease put with the ones that do not stop the shop.
const day = { open: '10:00', close: '23:00' }
const week = (over: Record<number, unknown> = {}) => ({ alcohol_hours: { mode: 'stop', days: Array.from({ length: 7 }, (_, i) => (i in over ? over[i] : day)) } })
const MEL = 'Australia/Melbourne'
// 28 Dec 2026 is a Monday; Melbourne is UTC+11.
const at = (hm: string, ymd = '2026-12-28') => new Date(`${ymd}T${hm}:00+11:00`)

describe('which items are alcohol', () => {
  it.each([
    [{ name: 'Shiraz', alcohol_percentage: '14.5' }, true], [{ name: 'Lager', is_age_restricted: true }, true], [{ name: 'Pinot', pos_categories: { name: 'Wine' } }, true],
    [{ name: 'Pale Ale 5.0%', is_age_restricted: true }, true], [{ name: 'Marlboro Gold', is_age_restricted: true, category: 'Cigarettes' }, false],
    [{ name: 'Non-alcoholic lager', pos_categories: { name: 'Beer' } }, false], [{ name: 'Zero 0.0%', category: 'Beer', is_age_restricted: true }, false], [{ name: 'Kombucha', alcohol_percentage: 0.4 }, false],
    [{ name: 'Ginger beer', category: 'Soft drinks' }, false], [{ name: 'Flat white' }, false],
  ])('%j → %s', (p, yes) => expect(isAlcohol(p)).toBe(yes))
  it('tobacco still asks for age, and wine nobody ticked does too', () => { expect(is18Plus({ name: 'Marlboro', is_age_restricted: true, category: 'Cigarettes' })).toBe(true); expect(is18Plus({ name: 'Pinot', category: 'Wine' })).toBe(true) })
})

describe('the hours on the licence', () => {
  it('inside says nothing; outside says the hours and the time, in words', () => {
    const h = readAlcoholHours(week())
    expect(outsideHours(h, MEL, at('10:00'))).toBeNull(); expect(outsideHours(h, MEL, at('22:59'))).toBeNull()
    expect(outsideHours(h, MEL, at('23:20'))).toBe('The liquor licence allows alcohol to be sold from 10 am to 11 pm on Monday. It is 11.20 pm now.')
  })
  it('hours that run past midnight belong to the night before', () => {
    const h = readAlcoholHours(week({ 0: { open: '12:00', close: '01:00' } }))
    expect(outsideHours(h, MEL, at('00:30'))).toBeNull()
    expect(outsideHours(h, MEL, at('01:00'))).toContain('10 am to 11 pm on Monday')
  })
  it('a day with none, and one date that differs', () => {
    const h = readAlcoholHours({ alcohol_hours: { ...week({ 1: null }).alcohol_hours, dates: { '2027-03-26': null } } })
    expect(outsideHours(h, MEL, at('12:00'))).toBe('The liquor licence does not allow alcohol to be sold on Monday.')
    expect(outsideHours(h, MEL, at('12:00', '2027-03-26'))).toBe('The liquor licence does not allow alcohol to be sold on this date.')
  })
  it('the shop\'s clock, not the device\'s', () => {
    expect(outsideHours(readAlcoholHours(week()), 'Australia/Perth', at('10:30'))).toContain('7.30 am')
  })
  it('half-filled hours are no hours', () => { for (const bad of [null, {}, { alcohol_hours: { days: [day] } }, week({ 3: { open: '9', close: '10' } })]) expect(readAlcoholHours(bad)).toBeNull() })
})

describe('the till', () => {
  const cart = [{ name: 'Shiraz', alcohol_percentage: 14 }, { name: 'Chips' }]
  it('no hours set: nothing changes', () => { rememberAlcoholHours({}); expect(alcoholStop(cart, at('03:00'))).toBeNull() })
  it('outside the hours it says so, in the way the owner chose, with no request', () => {
    const net = vi.fn(); vi.stubGlobal('fetch', net)
    rememberAlcoholHours({ ...week(), business_timezone: MEL })
    expect(alcoholStop(cart, at('23:30'))).toMatchObject({ mode: 'stop', items: ['Shiraz'] })
    expect(alcoholStop([{ name: 'Chips' }], at('23:30'))).toBeNull(); expect(alcoholStop(cart, at('12:00'))).toBeNull()
    expect(net).not.toHaveBeenCalled(); vi.unstubAllGlobals()
  })
  it('both tills ask, before the ID question and before anything is saved', () => {
    for (const t of ['terminal', 'terminal-next']) {
      const s = readFileSync(`src/app/pos/(fullscreen)/${t}/page.tsx`, 'utf8'), sale = s.slice(s.indexOf('async function processSale'))
      expect(sale.indexOf('alcoholStop(')).toBeGreaterThan(0)
      expect(sale.indexOf('alcoholStop(')).toBeLessThan(sale.indexOf('setShowAgeModal(true)'))
      expect(s).toContain('<RefuseSale ')
    }
  })
})

describe('18 or over', () => {
  it.each([['2008-12-28', true], ['2008-12-29', false], ['2008-02-29', true], ['2012-01-01', false], ['', null], ['2008-02-31', null], ['2030-01-01', null], ['1800-01-01', null]] as const)('%s → %s', (b, yes) => expect(is18(b, '2026-12-28')).toBe(yes))
  it('the postcode is taken from the address, not the street number', () => { expect(postcodeOf('1234 High St, Altona VIC 3018')).toBe('3018'); expect(postcodeOf('Flat 2')).toBeNull() })
  it('the order says which lines are 18+, from the shop\'s own item', () => {
    const v = verifyOrder({ lines: [{ product_id: 'a', quantity: 1 }, { product_id: 'b', quantity: 1 }], products: [{ id: 'a', name: 'Shiraz', price: 20, alcohol_percentage: 14 }, { id: 'b', name: 'Chips', price: 3 }], modifiers: [], settings: { enabled: true, accept_orders: true } })
    expect(v.ok && v.items.map(i => i.age_restricted)).toEqual([true, undefined])
  })
  it('it is not handed over until ID was checked; after a refusal only the rest is', () => {
    const wine = { product_name: 'Shiraz', age_restricted: true }, chips = { product_name: 'Chips' }, h = (result: 'checked' | 'refused') => ({ result, reason: null, at: '', by: null })
    expect(mayComplete([wine], null)).toContain('Check their ID'); expect(mayComplete([wine], h('checked'))).toBeNull()
    expect(mayComplete([wine], h('refused'))).toContain('Cancel the order'); expect(mayComplete([wine, chips], h('refused'))).toBeNull(); expect(mayComplete([chips], null)).toBeNull()
  })
})

describe('the shop\'s papers', () => {
  const row = (kind: string, expiry_date: string | null, title: string | null = null) => ({ id: kind, title, category: 'licence_' + kind, expiry_date, status: 'pending' })
  it('one that can close the shop comes first, and says so', () => {
    expect(needsYou([row('contents', '2026-12-20'), row('lease', '2027-02-10'), row('liquor', '2026-12-26'), row('music', '2027-02-10'), row('food', null)], '2026-12-27')).toEqual([
      { id: 'liquor', name: 'Liquor licence', words: 'Ended on 26 December 2026', stops: 'Without it the shop cannot sell alcohol.', ended: true },
      { id: 'contents', name: 'Building or stock insurance', words: 'Ended on 20 December 2026', stops: null, ended: true },
      { id: 'lease', name: 'Lease', words: 'Ends on 10 February 2027, in 45 days', stops: 'When it ends the shop can lose its premises.', ended: false },
    ])
  })
  it('it still counts on its last day', () => { expect(paperState(row('food', '2026-12-27'), '2026-12-27')).toMatchObject({ state: 'soon', words: 'Ends today' }) })
  it('one taken off the list, and an item of the checklist, are not in it', () => { expect(needsYou([{ ...row('liquor', '2020-01-01'), status: 'na' }, { id: 'x', title: 'CCTV', category: 'liquor', expiry_date: '2020-01-01' }], '2026-12-27')).toEqual([]) })
})
