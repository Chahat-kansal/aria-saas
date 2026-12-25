import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
import { onMenu, inMenuOrder, type AppMenu } from './app-menu'

const code = (f: string) => readFileSync(f, 'utf8')
const item = (id: string, price = 5) => ({ id, name: id, description: 'own words', price, image_url: null })
const menu = { menu_key: 'main', is_default: true, section_order: ['b', 'a'], item_overrides: { x: { hidden: true }, y: { price_override: 7.5, badge: ' New ', desc: 'menu words' } } } as unknown as AppMenu

describe('one shop, one menu', () => {
  it('shows the menu\'s own price, words and badge, and leaves out what it hides', () => {
    const out = onMenu([item('x'), item('y'), item('z')], menu)
    expect(out.map(p => p.id)).toEqual(['y', 'z'])
    expect(out[0]).toMatchObject({ price: 7.5, badge: 'New', description: 'menu words' })
    expect(out[1]).toMatchObject({ price: 5, badge: null, description: 'own words' })
  })
  it('a shop with no menu set up shows every item as it is', () => {
    expect(onMenu([item('x')], null)).toEqual([{ ...item('x'), badge: null }])
  })
  it('puts the sections in the owner\'s order, then the rest as they were', () => {
    expect(inMenuOrder([{ id: 'c' }, { id: 'a' }, { id: 'b' }], menu).map(c => c.id)).toEqual(['b', 'a', 'c'])
  })
  it('no page inside the app links to the older menu address', () => {
    for (const f of ['src/app/[slug]/HubClient.tsx', 'src/app/[slug]/CxTabBar.tsx', 'src/app/[slug]/cart/CartClient.tsx', 'src/app/community/[slug]/page.tsx', 'src/app/menu/[slug]/order/[orderNumber]/OrderTrackingClient.tsx'])
      expect(code(f).match(/['"`]\/menu\/['"`$][^\n]{0,40}/g)?.filter(m => !/order\//.test(m)) ?? [], f).toEqual([])
  })
  it('the printed QR addresses open the app menu', () => {
    for (const f of ['src/app/menu/[slug]/page.tsx', 'src/app/menu/[slug]/[menu_key]/page.tsx']) expect(code(f), f).toMatch(/redirect\('\/' \+ home\.slug \+ '\/menu/)
  })
  it('the menu, the item page and the order all charge the menu\'s price', () => {
    for (const f of ['src/app/[slug]/page.tsx', 'src/app/[slug]/menu/page.tsx', 'src/app/[slug]/item/[id]/page.tsx', 'src/app/[slug]/search/page.tsx']) expect(code(f), f).toMatch(/onMenu\(/)
    expect(code('src/app/api/public/place-order/[business_id]/route.ts')).toMatch(/body\.source === 'online'/)
  })
  it('the cart never places a second order for one waiting to be paid', () => {
    const c = code('src/app/[slug]/cart/CartClient.tsx')
    expect(c.indexOf('if (unpaid) { setPaying(true); return }')).toBeGreaterThan(0)
    expect(c.indexOf('if (unpaid) { setPaying(true); return }')).toBeLessThan(c.indexOf("fetch('/api/public/place-order/'"))
  })
})
