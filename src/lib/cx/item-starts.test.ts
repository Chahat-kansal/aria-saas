import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { changedOptions, oneOnly, opensAt, startsProblem } from './item-starts'

const stored = [{ id: 'a', name: 'Chicken', is_default: true, price_cents: 200, price_adjustment: 2 }, { id: 'b', name: 'Falafel', is_default: false, price_cents: 0, price_adjustment: 0 }]
const sent = (a: object = {}, b: object = {}) => [{ id: 'a', name: '', on: true, price: 2, ...a }, { id: 'b', name: '', on: false, price: 0, ...b }]
const many = { name: 'Wrap', selection_type: 'multi', max: 7 }, one = { name: 'Milk', selection_type: 'single', max: 1 }

describe('what an item starts with is the owner\'s choice', () => {
  it('adds up what the item costs when it is opened', () => {
    expect(opensAt(14, sent())).toBe(16); expect(opensAt(14, sent({ price: 0 }))).toBe(14); expect(opensAt(14, sent({ gone: true }))).toBe(14); expect(opensAt(4.5, [{ on: true, price: 0.1 }, { on: true, price: 0.2 }])).toBe(4.8)
  })
  it('refuses what a customer could not order, in plain words', () => {
    expect(startsProblem(many, stored, sent({}, { on: true }), [])).toBeNull()
    expect(startsProblem(one, stored, sent({}, { on: true }), [])).toMatch(/Only one option/)
    expect(startsProblem({ ...many, max: 2 }, stored, sent({}, { on: true }), [{ name: 'Feta', on: true, price: 1 }])).toMatch(/up to 2/)
    expect(startsProblem(many, stored, sent({ gone: true }, { gone: true }), [])).toMatch(/at least one/)
    expect(startsProblem(many, stored, sent(), [{ name: ' chicken ', on: false, price: 1 }])).toMatch(/already on the list/)
    expect(startsProblem(many, stored, sent().slice(1), [])).toMatch(/changed since/)
  })
  it('one-only lists are told apart the way the customer page does it', () => {
    expect(oneOnly(one)).toBe(true); expect(oneOnly(many)).toBe(false); expect(oneOnly({ name: 'x', selection_type: 'multiple', max: 5 })).toBe(false)
  })
  it('writes only what changed', () => {
    expect(changedOptions(stored, sent())).toEqual([])
    expect(changedOptions(stored, sent({ price: 0 }, { on: true }))).toEqual([{ id: 'a', price_adjustment: 0 }, { id: 'b', is_default: true }])
    expect(changedOptions(stored, sent({ gone: true }))).toEqual([{ id: 'a', is_active: false, is_default: false }])
  })
  it('the item is pointed at its own list only after that list is complete', () => {
    const r = readFileSync('src/app/api/cx-app/starts/route.ts', 'utf8')
    expect(r.indexOf(".from('pos_modifiers').insert([")).toBeGreaterThan(0)
    expect(r.indexOf("update({ group_id: made.id })")).toBeGreaterThan(r.indexOf(".from('pos_modifiers').insert(["))
    expect(r).toMatch(/bothOptionPrices\(/)
  })
})
