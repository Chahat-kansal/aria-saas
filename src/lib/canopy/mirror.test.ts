import { describe, expect, it } from 'vitest'
import { cut, follower, joiner, openKey, seal, secret, unseal, type FromEye, type FromShop } from './mirror'

const K = 'ab'.repeat(32), full = { type: 2 }, meta = { type: 4 }, bit = { type: 3 }
describe('the sealed channel', () => {
  it('opens what it sealed, and nothing sealed with another key, by the other side, or changed on the way', async () => {
    const key = await openKey(K), m: FromShop = { t: 'ev', id: 'a', n: 0, events: [{ text: 'Café — $4.50' }] }, s = await seal(key, 'shop', m)
    expect(await unseal(key, 'shop', s)).toEqual(m); expect(s).not.toContain('Caf')
    expect(await unseal(key, 'eye', s)).toBeNull(); expect(await unseal(await openKey('cd'.repeat(32)), 'shop', s)).toBeNull()
    expect(await unseal(key, 'shop', s.slice(0, -6) + 'AAAA==')).toBeNull(); expect(await unseal(key, 'shop', 'not it')).toBeNull()
  })
  it('a big screen goes in pieces and comes back whole, whatever order they land in', () => {
    const s = 'x'.repeat(25) + 'y', p = cut(s, 'm', 10), j = joiner(); expect(p.map(x => x.d.length)).toEqual([10, 10, 6])
    expect([p[2], p[0], p[1]].map(j)).toEqual([null, null, s]); expect(j({ m: 'q', i: 5, of: 2, d: '' })).toBeNull(); expect(j(null)).toBeNull()
  })
  it('the owner can only say hello: no message asks the shop to do anything', () => {
    const all: Array<Required<FromEye>> = [{ t: 'hi', eye: 'e', watch: null, need: true }]; expect(Object.keys(all[0]).sort()).toEqual(['eye', 'need', 't', 'watch'])
  })
})
describe('following the screen', () => {
  it('waits for a whole screen, then plays on', () => {
    const f = follower(); expect(f(4, [bit])).toMatchObject({ need: true, play: [] }); expect(f(5, [bit, meta, full, bit])).toEqual({ play: [meta, full, bit], fresh: true, need: false }); expect(f(6, [bit])).toEqual({ play: [bit], fresh: false, need: false })
  })
  it('a window that opens sends the whole screen again: start clean from the newest one', () => {
    const f = follower(); f(0, [meta, full]); expect(f(1, [bit, meta, full, bit, meta, full])).toEqual({ play: [meta, full], fresh: true, need: false })
  })
  it('a missed message stops it until a whole screen comes: never a half-right one', () => {
    const f = follower(); f(0, [meta, full]); expect(f(2, [bit])).toMatchObject({ need: true, play: [] }); expect(f(3, [bit])).toMatchObject({ need: true }); expect(f(4, [meta, full])).toMatchObject({ fresh: true })
  })
})
describe('what stays hidden', () => {
  it('PINs, passwords, cards and bank details; not prices, names or searches', () => {
    for (const b of [{ type: 'password' }, { name: 'staff_pin' }, { autocomplete: 'cc-number' }, { label: 'Card number' }, { label: 'BSB' }, { id: 'account-number' }, { label: 'Tax file number' }]) expect(secret(b)).toBe(true)
    for (const b of [{ name: 'price' }, { label: 'Search products' }, { label: 'Shopping list' }, { name: 'spinner' }, { label: 'Cash in the drawer' }]) expect(secret(b)).toBe(false)
  })
})
