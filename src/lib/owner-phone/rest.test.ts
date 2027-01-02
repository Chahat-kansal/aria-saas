import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { weigh } from '@/lib/push/allowance'
import { ALL_ON, howLong, normaliseRest, resting, verdict, wakesIn, type Check, type Facts } from './rest'

const c = (state: Check['state'], title = 'The till'): Check => ({ id: title, title, state, line: '' }), NOW = Date.parse('2027-01-02T10:00:00Z'), H = 3_600_000
const facts = (o: Partial<Facts>): Facts => ({ now: NOW, open_for: null, shut_for: null, last_sale: null, late: [], orders: [], tills: [], bills: [], refunds: [], day: '2027-01-02', ...o })

describe('ARIA-PHONE-7 — Clock off never says fine on a guess', () => {
  it('fine only when everything was read and nothing needs the owner', () => {
    expect(verdict([c('ok'), c('later')], false)).toMatchObject({ kind: 'clear', title: 'You’re fine.' })
    expect(verdict([c('ok'), c('unknown')], false)).toMatchObject({ kind: 'unsure' }); expect(verdict([c('ok'), c('unknown')], false).line).toContain('the till')
    expect(verdict([], null).kind).toBe('unsure')
    expect(verdict([c('look'), c('unknown', 'Stock')], true)).toMatchObject({ kind: 'look', title: 'One thing first', line: 'And I could not check stock.' })
  })
  it('a quiet till counts from the last sale, from opening, and from when the owner left, whichever is latest', () => {
    const f = facts({ open_for: 300, last_sale: NOW - 2 * H })
    expect(wakesIn(f, ALL_ON, NOW - 3 * H)).toHaveLength(1); expect(wakesIn(f, ALL_ON, NOW - H / 2)).toEqual([]); expect(wakesIn({ ...f, open_for: 40 }, ALL_ON, NOW - 3 * H)).toEqual([]); expect(wakesIn({ ...f, open_for: null }, ALL_ON, NOW - 3 * H)).toEqual([])
  })
  it('each thing has one key, so it wakes once, and only what was chosen wakes', () => {
    const f = facts({ shut_for: 75, tills: ['a'], bills: ['b', 'c'], orders: [{ id: 'o', number: '12', minutes: 11 }, { id: 'p', number: null, minutes: 3 }], late: [{ id: 'm', name: 'Maya', minutes: 25 }, { id: 'n', name: 'Ben', minutes: 12 }], refunds: [{ id: 'r', amount: 120 }, { id: 's', amount: 20 }] })
    const w = wakesIn(f, ALL_ON, NOW - H); expect(w.map(x => x.title)).toEqual(['An online order is waiting', 'Maya has not turned up', 'A till is still open', '2 table bills are still open', 'A refund of $120.00'])
    expect(new Set(w.map(x => x.key)).size).toBe(5); expect(wakesIn({ ...f, now: NOW + 3e5 }, ALL_ON, NOW - H).map(x => x.key)).toEqual(w.map(x => x.key))
    expect(wakesIn(f, { order: false, late: false, quiet: false, open: false, refund: false }, NOW - H)).toEqual([]); expect(wakesIn({ ...f, shut_for: 20 }, { ...ALL_ON, order: false, late: false, refund: false }, NOW - H)).toEqual([])
  })
  it('a rest ends by itself, and a broken note is no rest', () => {
    const d = normaliseRest({ on: true, since: new Date(NOW).toISOString(), until: new Date(NOW + H).toISOString(), user_id: 'u' }); expect(resting(d, NOW)).toBe(true); expect(resting(d, NOW + 2 * H)).toBe(false); expect(d.wake).toEqual(ALL_ON)
    for (const bad of [null, {}, { on: true }, { on: true, since: 'x', until: 'y', user_id: 'u' }]) expect(normaliseRest(bad).on).toBe(false)
  })
  it('safety, fraud and sign-in alerts are never kept back, and if the rest cannot be read the alert goes out', () => {
    for (const kind of ['security_new_sign_in', 'supplier_bank_details', 'food_safety_check', 'fraud_watch']) expect(weigh({ kind }), kind).toBe('always')
    const p = readFileSync('src/lib/push/notifyOwner.ts', 'utf8'); expect(p).toContain("always: weight === 'always'"); expect(p).toMatch(/always \|\| \/\^rest-\//); expect(p).toMatch(/clock off not read[^}]*return null/)
  })
  it('says how long in words', () => { expect(howLong(20_000)).toBe('less than a minute'); expect(howLong(192 * 60_000)).toBe('3 h 12 min'); expect(howLong(2 * H)).toBe('2 h') })
})
