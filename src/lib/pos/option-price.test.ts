import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bothOptionPrices, optionCents } from './option-price'

describe('one price for an option, online and at the till', () => {
  it('reads whichever of the two is filled in, and a discount stays a discount', () => {
    expect(optionCents({ price_cents: 0, price_adjustment: '0.90' })).toBe(90)
    expect(optionCents({ price_cents: 250, price_adjustment: 0 })).toBe(250)
    expect(optionCents({ price_cents: 0, price_adjustment: -0.5 })).toBe(-50)
    expect(optionCents({})).toBe(0)
  })
  it('saves both, from either', () => {
    expect(bothOptionPrices({ price_adjustment: '1.10' })).toEqual({ price_cents: 110, price_adjustment: 1.1 })
    expect(bothOptionPrices({ price_cents: 70 })).toEqual({ price_cents: 70, price_adjustment: 0.7 })
    expect(bothOptionPrices({ price_adjustment: 0 })).toEqual({ price_cents: 0, price_adjustment: 0 })
    expect(bothOptionPrices({ name: 'Oat' })).toEqual({})
  })
  it('every screen that sells an option, and every route that saves one, goes through here', () => {
    for (const f of ['src/app/[slug]/item/[id]/page.tsx', 'src/app/menu/[slug]/page.tsx', 'src/app/menu/[slug]/[menu_key]/page.tsx', 'src/lib/ordering/modifier-groups.ts', 'src/app/api/public/place-order/[business_id]/route.ts'])
      expect(readFileSync(f, 'utf8'), f).toMatch(/optionCents\(/)
    for (const f of ['src/app/api/pos/modifiers/route.ts', 'src/app/api/pos/modifiers/[id]/route.ts', 'src/app/api/pos/menu/modifier-options/route.ts', 'src/lib/pos/cafe-modifier-seed.ts'])
      expect(readFileSync(f, 'utf8'), f).toMatch(/bothOptionPrices\(/)
  })
})
