import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { doorTime } from './door-time'

const page = readFileSync('src/app/pos/page.tsx', 'utf8'), shop = readFileSync('src/components/pos/register/ShopRegister.tsx', 'utf8') + readFileSync('src/components/pos/register/ShopScene.tsx', 'utf8')
describe('the Register screen as a shop', () => {
  it('writes the opening time on the door, or nothing it is unsure of', () => {
    expect([doorTime('Wed 23 Dec at 3:31 pm AEDT'), doorTime('Wed, 23 Dec, 3:31 pm'), doorTime('')]).toEqual(['Wed 3:31 pm', 'Wed 3:31 pm', null])
  })
  it('has everything the old screen has, and the old screen is still there', () => {
    for (const to of ['/pos/mobile', '/dashboard/reorder']) { expect(shop).toContain(to); expect(page).toContain(`href="${to}"`) }
    for (const w of ['Avg basket', 'Est. cash in drawer', 'Best seller', 'New sale', 'Close register', 'Switch POS user', 'Mobile selling', 'Last 7 days', 'Opening float', 'Open register', 'p.insight', 'p.error']) expect(shop).toContain(w)
    for (const w of ['Revenue this session', 'New Sale', 'Close Register', 'Opening Float']) expect(page).toContain(w)
  })
})
