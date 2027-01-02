import { describe, it, expect, vi, beforeEach } from 'vitest'
// M194 — one word, only when switched on and only with enough to go on; completed sales; never a number.
const h = vi.hoisted(() => ({ on: true, asked: [] as Array<Record<string, unknown>>, counts: [] as Array<number | null> }))
vi.mock('@/lib/cx/app-settings', () => ({ loadApp: async () => ({ pulse: { on: h.on } }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => {
  const a: Record<string, unknown> = {}; h.asked.push(a); const n = h.counts[h.asked.length - 1]
  const q: Record<string, unknown> = { select: () => q, eq: (c: string, v: unknown) => { a[c] = v; return q }, not: (c: string, o: string, v: unknown) => { a['not ' + c] = v; return q }, gt: (_c: string, v: unknown) => { a.from = v; return q }, lte: (_c: string, v: unknown) => { a.to = v; return q }, then: (f: (r: unknown) => unknown) => Promise.resolve(f(n === null ? { count: null, error: { message: 'down' } } : { count: n ?? 0, error: null })) }
  return q
} } }))
const { pulseOf, hourEnding, shopPulse } = await import('./shop-pulse')
const { normaliseApp } = await import('@/lib/cx/app-doc')
let n = 0
beforeEach(() => { h.on = true; h.asked = []; h.counts = []; n++ })

describe('the word', () => {
  it.each([
    [20, [10, 11, 9, 10], 'busier'], [10, [10, 11, 9, 10], 'usual'], [4, [10, 11, 9, 10], 'quieter'],
    [20, [10, 11, 9], null], [20, [10, 0, 0, 11, 9], null], [9, [4, 4, 4, 4], null], [0, [10, 11, 9, 10], null], [7, [5, 5, 5, 5], 'usual'],
  ] as Array<[number, number[], string | null]>)('%s now against %j is %s', (now, before, want) => { expect(pulseOf(now, before)).toBe(want) })
})
describe('the hour', () => {
  it('is the same wall clock when the clocks have changed in between', () => {
    const now = new Date('2027-04-07T00:30:00Z') // Wed 10:30 in Melbourne, after daylight saving ended on 4 April
    expect(hourEnding(now, 0, 'Australia/Melbourne')).toEqual(['2027-04-06T23:30:00.000Z', '2027-04-07T00:30:00.000Z'])
    expect(hourEnding(now, 1, 'Australia/Melbourne')[1]).toBe('2027-03-30T23:30:00.000Z') // 10:30 then was 23:30 UTC
  })
})
describe('the shop', () => {
  it('is off until switched on, and then reads nothing', async () => {
    expect(normaliseApp({}).pulse.on).toBe(false); h.on = false
    expect(await shopPulse('s' + n, null)).toBeNull(); expect(h.asked).toEqual([])
  })
  it('counts completed, real sales of this shop only, and looks once in five minutes', async () => {
    h.counts = [20, 10, 10, 10, 10, 10, 10, 10, 10]
    expect(await shopPulse('s' + n, 'Australia/Melbourne')).toBe('busier'); expect(h.asked).toHaveLength(9)
    expect(h.asked.every(a => a.status === 'completed' && a.business_id === 's' + n && a['not is_training'] === true)).toBe(true)
    await shopPulse('s' + n, 'Australia/Melbourne'); expect(h.asked).toHaveLength(9)
  })
  it('a read that failed says nothing', async () => { h.counts = [20, 10, null, 10, 10, 10, 10, 10, 10]; expect(await shopPulse('s' + n, null)).toBeNull() })
})
