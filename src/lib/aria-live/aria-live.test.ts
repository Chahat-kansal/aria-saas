import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { OwnerJob } from '@/lib/owner-app/jobs'
import { companionOn, inShort, jobNews, lookAgainMs, openWish, stepOf } from './desk'
import { afterDiscount, crateOf, lastsFor, startQty } from './pack'
import { SWITCHES } from './switches'
import { SWITCH_KEYS } from './switch-store'
import { answerBody, nextFind, type Find } from './find-types'
import { readCast } from './cast'
import { CHARACTERS, FURS, isCast, readDress } from './character'

describe('the order', () => {
  it('a crate is a round number with room to go up and down', () => {
    expect(crateOf(24)).toBe(6); expect(crateOf(1)).toBe(1); expect(crateOf(37)).toBe(10); expect(crateOf(900)).toBe(250)
    for (const n of [1, 7, 24, 60, 240, 900]) expect(crateOf(n) * 6).toBeGreaterThanOrEqual(n)
  })
  it('uses the real case size when six cases can cover it, and ignores one that cannot', () => { expect(crateOf(24, 12)).toBe(12); expect(crateOf(200, 6)).toBe(50) })
  it('starts on enough, never on less than was asked for', () => { for (const suggested of [1, 9, 24, 61]) expect(startQty({ suggested, step: crateOf(suggested) })).toBeGreaterThanOrEqual(suggested) })
  it('says how long it lasts from what really sells, and nothing when that is unknown', () => {
    expect(lastsFor({ on_hand: 4, per_day: 5 }, 24, 5)).toEqual({ days: 5, words: 'Lasts until Wednesday' }) // Friday and five days
    expect(lastsFor({ on_hand: 0, per_day: 5 }, 2, 5)?.words).toBe('Would not last the day')
    expect(lastsFor({ on_hand: 4, per_day: 0 }, 24, 5)).toBeNull()
    expect(lastsFor({ on_hand: -8, per_day: 5 }, 24, 5)?.days).toBe(4) // a count below zero is no stock, not a debt
  })
})
describe('the discount', () => {
  it('knows what is still made, says so when it is a loss, and never guesses a cost', () => {
    expect(afterDiscount({ price: 5.5, cost: 2.1 }, 20)).toEqual({ price: 4.4, keep: 2.3 }); expect(afterDiscount({ price: 5.5, cost: 4.5 }, 30).keep).toBeLessThan(0)
    expect(afterDiscount({ price: 5.5, cost: null }, 20).keep).toBeNull(); expect(afterDiscount({ price: 5.5, cost: 0 }, 20).keep).toBeNull()
  })
})
describe('the switches', () => {
  it('every drawing has a setting behind it and every setting a drawing', () => { expect(SWITCHES.map(s => s.key).sort()).toEqual([...SWITCH_KEYS].sort()) })
  it('draws at both ends and in between without a broken number', () => { for (const s of SWITCHES) for (const p of [0, .01, .33, .5, .87, 1]) expect(s.f(p), `${s.key} at ${p}`).not.toMatch(/NaN|undefined|Infinity/) })
})
describe('the assistant', () => {
  const job = (id: string, status: OwnerJob['status'], extra: Partial<OwnerJob> = {}) => ({ id, status, title: id, steps: [], completed_at: null, ...extra }) as unknown as OwnerJob
  it('tells an app from a question', () => {
    expect(openWish('open stock')).toBe('stock'); expect(openWish('Show me the roster.')).toBe('roster'); expect(openWish('go to my reports')).toBe('reports')
    expect(openWish('why was Tuesday slow?')).toBeNull(); expect(openWish('open a new account with the milk supplier today')).toBeNull(); expect(openWish('open')).toBeNull()
  })
  it('the first look announces nothing; after that each piece of news is told once', () => {
    const first = jobNews([job('a', 'done')], null); expect(first.finished).toEqual([])
    const second = jobNews([job('a', 'done'), job('b', 'done'), job('c', 'failed'), job('d', 'needs_input'), job('e', 'running')], first.seen)
    expect([second.finished, second.stuck, second.asks].map(l => l.map(j => j.id))).toEqual([['b'], ['c'], ['d']])
    expect(jobNews([job('b', 'done')], second.seen).finished).toEqual([])
  })
  it('looks often only while something is running', () => { expect(lookAgainMs(2)).toBeLessThan(60_000); expect(lookAgainMs(0)).toBeGreaterThanOrEqual(5 * 60_000) })
  it('says the step it is on', () => { expect(stepOf(job('a', 'running', { steps: [{ label: 'Reading sales', state: 'active' }] }))).toBe('Reading sales'); expect(stepOf(job('a', 'needs_input'))).toMatch(/you/) })
  it('puts one sentence in the bubble, without the markup', () => { expect(inShort('**Sales are up.** Then a long table follows.')).toBe('Sales are up.'); expect(inShort('x'.repeat(300))).toBe('I’ve written it out for you.') })
  it('is here unless sent off', () => { expect([companionOn(null), companionOn('on'), companionOn('off')]).toEqual([true, true, false]) })
  it('every character has a picture to choose it by and a colour that exists', () => { for (const c of CHARACTERS) { expect(existsSync(`public/aria-live/${c.id}.webp`), c.id).toBe(true); if (isCast(c.id)) expect(existsSync(`public/aria-live/${c.id}.bin`), c.id).toBe(true); expect(c.fur in FURS).toBe(true) } })
  it('every sculpted person arrives whole: a head, a body, two arms, two legs and a face to put feelings on', () => {
    for (const c of CHARACTERS.filter(x => isCast(x.id))) {
      const b = readFileSync(`public/aria-live/${c.id}.bin`), p = readCast(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)
      for (const k of ['head', 'body', 'armL', 'armR', 'legL', 'legR']) expect(p.shapes.some(s => s.part === k), `${c.id} ${k}`).toBe(true)
      for (const s of p.shapes) { expect(Math.max(...Array.from(s.idx as ArrayLike<number>).slice(0, 60_000)), `${c.id} ${s.part}`).toBeLessThan(s.v); expect(s.pos.some(Number.isNaN)).toBe(false) }
      expect(p.eye[2], `${c.id} eyes sit on the face`).toBeGreaterThan(.3); expect(b.byteLength).toBeLessThan(800_000)
    }
  })
  it('wears the usual when what was kept makes no sense', () => { expect(readDress('{"fur":"sky","apron":"tin","hat":"cap"}')).toEqual({ who: 'puppy', fur: 'sky', apron: 'green', hat: 'cap' }); expect(readDress('{oops')).toEqual({ who: 'puppy', fur: 'honey', apron: 'green', hat: 'none' }); expect(readDress('{"who":"owl"}')).toMatchObject({ who: 'owl', fur: 'teal' }) })
})
describe('what she finds', () => {
  const find = (id: string, weight: number, pages: string[] = []): Find => ({ id, weight, pages, icon: 'note', title: id, why: '', spots: [], fixes: [] })
  const all = [find('late', 95, ['/dashboard/staff']), find('bill', 74), find('hours', 40, ['/dashboard/staff']), find('cost', 34, ['/dashboard/inventory'])]
  it('speaks about the page the owner is on first, and interrupts other pages only for what matters', () => {
    expect(nextFind(all, '/dashboard/inventory', new Set(), false)?.id).toBe('cost'); expect(nextFind(all, '/dashboard/website', new Set(), false)?.id).toBe('late')
    expect(nextFind(all, '/dashboard/website', new Set(['late', 'bill']), false)).toBeNull(); expect(nextFind(all, '/dashboard', new Set(['late', 'bill']), true)?.id).toBe('hours')
    expect(nextFind(all, '/dashboard/inventory-old', new Set(['late', 'bill']), false)).toBeNull() // another page that only starts the same
  })
  it('goes quiet after three times "not today", except for what cannot wait', () => { const no = new Set(['x', 'y', 'z']); expect(nextFind(all.slice(1), '/dashboard', no, true)).toBeNull(); expect(nextFind(all, '/dashboard', no, true)?.id).toBe('late') })
  const ask = { type: 'ask' as const, label: '', done: '', ask: '', field: 'clock_out', value: '', url: '', method: 'PATCH' as const, body: { reason: 'r' } }
  it('a finish after midnight belongs to the next day, and nonsense is not sent', () => {
    const t = { ...ask, input: 'time' as const, day: '2026-12-31', after: '18:00' }
    expect(answerBody(t, '22:30')).toEqual({ body: { reason: 'r', clock_out: '2026-12-31T22:30' } }); expect(answerBody(t, '01:15')).toEqual({ body: { reason: 'r', clock_out: '2027-01-01T01:15' } })
    for (const bad of ['', '25:00', 'noon']) expect(answerBody(t, bad)).toHaveProperty('error')
  })
  it('a cost is an amount above nothing', () => { const m = { ...ask, field: 'cost_price', input: 'money' as const, body: {} }; expect(answerBody(m, '$2.406')).toEqual({ body: { cost_price: 2.41 } }); for (const bad of ['', '0', '-3', 'abc']) expect(answerBody(m, bad)).toHaveProperty('error') })
})
