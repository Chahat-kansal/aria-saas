import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { withBothPrices } from './extra-price'
import { seedCafeModifierLibrary } from './cafe-modifier-seed'

describe('an extra costs the same at the till and online', () => {
  it('fills whichever price field the writer left out', () => {
    expect(withBothPrices({ price_adjustment: 0.9 })).toEqual({ price_adjustment: 0.9, price_cents: 90 })
    expect(withBothPrices({ price_adjustment: '1.10' })).toMatchObject({ price_cents: 110 })
    expect(withBothPrices({ price_cents: 250 })).toEqual({ price_cents: 250, price_adjustment: 2.5 })
  })
  it('a discount stays a discount, and clearing the price clears both', () => {
    expect(withBothPrices({ price_adjustment: -0.5 }).price_adjustment).toBe(-0.5)
    expect(withBothPrices({ price_adjustment: -0.5 })).toMatchObject({ price_cents: -50 })
    expect(withBothPrices({ price_adjustment: null })).toMatchObject({ price_cents: 0 })
  })
  it('an update that does not touch the price leaves both alone', () => {
    expect(withBothPrices({ name: 'Oat milk' })).toEqual({ name: 'Oat milk' })
  })
  it('the café starter menu saves both prices for every extra', async () => {
    const rows: Array<Record<string, unknown>> = []
    const db = { from: (t: string) => {
      const q: Record<string, unknown> = {
        select: () => q, eq: () => q, limit: () => q, ilike: () => q, in: () => q,
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: { id: 'g' }, error: null }),
        insert: (r: unknown) => { if (t === 'pos_modifiers') rows.push(...(r as typeof rows)); return q },
        then: (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(f),
      }
      return q
    } }
    await (seedCafeModifierLibrary as unknown as (...a: unknown[]) => Promise<unknown>)(db, 'b1')
    expect(rows.length).toBeGreaterThan(20)
    for (const r of rows) expect(r.price_cents).toBe(Math.round(Number(r.price_adjustment) * 100))
  })
  it.each(['src/app/api/pos/modifiers/route.ts', 'src/app/api/pos/modifiers/[id]/route.ts', 'src/app/api/pos/menu/modifier-options/route.ts'])('%s writes through withBothPrices', p => {
    expect(readFileSync(p, 'utf8')).toMatch(/(insert|update)\(withBothPrices\(/)
  })
})
