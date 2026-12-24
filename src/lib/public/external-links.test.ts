/** EXTERNAL-LINKS — rules every page a customer opens must keep. */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { shopWords } from './shop-words'
import { shownStatus } from '@/lib/products/availability'
import { isUnnamed } from '@/lib/loyalty/unnamed'

const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : [] })
const PAGES = ['src/app/[slug]', 'src/app/menu', 'src/app/store', 'src/app/kiosk'].flatMap(files)
const code = (p: string) => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')

describe('words by kind of shop', () => {
  it('a café has a menu and tables; a bottle shop and a gift shop do not', () => {
    for (const k of ['cafe', 'restaurant', 'bakery']) expect(shopWords(k).list).toBe('Menu')
    for (const k of ['liquor', 'gift', 'retail', null]) expect(Object.values(shopWords(k)).join(' ')).not.toMatch(/menu|table|kitchen|fresh|sugar|sauce/i)
  })
  it('no page draws a coffee cup for an item with no photo', () => {
    expect(PAGES.filter(p => !/OrderTrackingClient/.test(p) && code(p).includes('☕'))).toEqual([])
  })
})

describe('what a customer sees as sold out is what the order route refuses', () => {
  const p = { status: null, track_stock: true, track_inventory: true, stock_quantity: 0 }
  it('counted with none left is sold out while orders are on, and readable when they are off', () => {
    expect(shownStatus(p, true)).toBe('sold_out')
    expect(shownStatus(p, false)).toBeNull()
    expect(shownStatus({ ...p, track_stock: false }, true)).toBeNull()
    expect(shownStatus({ ...p, stock_quantity: 3 }, true)).toBeNull()
    expect(shownStatus({ ...p, status: 'sold_out', stock_quantity: 9 }, false)).toBe('sold_out')
  })
  it('every page that reads products to order from uses it', () => {
    for (const f of ['src/app/[slug]/page.tsx', 'src/app/[slug]/menu/page.tsx', 'src/app/[slug]/search/page.tsx', 'src/app/[slug]/item/[id]/page.tsx', 'src/app/menu/[slug]/page.tsx', 'src/app/menu/[slug]/[menu_key]/page.tsx']) expect(code(f), f).toMatch(/shownStatus\(/)
  })
  it('every menu page carries the weekend and holiday notice', () => {
    for (const f of ['src/app/menu/[slug]/page.tsx', 'src/app/menu/[slug]/[menu_key]/page.tsx']) expect(code(f), f).toMatch(/dayNotice=\{dayNotice\}/)
  })
})

describe('the name typed at sign-in', () => {
  it('is sent, and replaces the stand-in "Member"', () => {
    expect(isUnnamed('Member')).toBe(true); expect(isUnnamed(' ')).toBe(true); expect(isUnnamed('Aashi')).toBe(false)
    expect(code('src/app/[slug]/onboarding/OnboardingClient.tsx')).toMatch(/action: 'verify'[^}]*name:/)
    expect(code('src/app/api/cx/[slug]/auth/route.ts')).toMatch(/linkOrCreateMembership\([^)]*body\.name/)
  })
})

it('choose-one options swap with one tap', () => {
  for (const f of ['Generic', 'Food']) expect(code(`src/components/ordering/archetypes/${f}Archetype.tsx`).match(/const isDisabled = [^\n]*/g)!.every(l => l.includes('maxSelections !== 1'))).toBe(true)
})

describe('booking pages', () => {
  it('a lost connection is not called "not found" or "not available"', () => {
    for (const f of ['src/components/booking/BookingFlow.tsx', 'src/app/book/[slug]/manage/page.tsx', 'src/app/book/cancel/[token]/page.tsx']) expect(code(f), f).toMatch(/failed/i)
  })
  it('the phone back button steps back through a booking', () => expect(code('src/components/booking/BookingFlow.tsx')).toMatch(/useBackCloses\(/))
  it('only a cancelled booking is shown in red', () => expect(code('src/app/book/[slug]/manage/page.tsx')).not.toMatch(/status === 'confirmed' \? ACCENT/))
})

describe('the customer account and card', () => {
  it('the texts and emails switches are saved to the flags every send checks', () => {
    expect(code('src/app/[slug]/account/AccountClient.tsx')).toMatch(/saveConsent\('sms_consent'[\s\S]*saveConsent\('email_consent'/)
    const route = code('src/app/api/public/cx/[slug]/me/route.ts')
    expect(route).toMatch(/patch\.sms_consent = body\.sms_consent/); expect(route).toMatch(/patch\.email_consent = body\.email_consent/)
  })
  it('a wallet button shows only where it can work', () => expect(code('src/app/[slug]/wallet/WalletClient.tsx')).toMatch(/walletPass\?\.apple &&[\s\S]*walletPass\?\.google &&/))
  it('a number that is not a mobile does not become a member', () => expect(code('src/app/api/public/loyalty/[business_id]/enrol/route.ts')).toMatch(/if \(!normPhone\) return/))
})

describe('scan as you shop and the in-store chat', () => {
  const cart = code('src/app/in-store/[business_id]/cart/page.tsx')
  it('every check on the basket names the shop, which the route insists on', () => {
    const calls = cart.match(/scan-and-go\/cart\?[^`]*/g) ?? []
    expect(calls.length).toBeGreaterThan(1); expect(calls.every(c => c.includes('business_id='))).toBe(true)
  })
  it('the points number can be typed', () => expect(cart).toMatch(/setLoyaltyPhone\(e\.target\.value\)/))
  it('an item taken off sale cannot be scanned in', () => expect(code('src/app/api/public/scan-and-go/cart/route.ts')).toMatch(/eq\('is_active', true\)\.is\('deleted_at', null\)/))
  it('no unfinished words or dietary questions are offered as buttons', () => {
    const chips = code('src/app/in-store/[business_id]/KioskClient.tsx').match(/CHIPS_BY_INDUSTRY[\s\S]*?\n\}/)![0]
    expect((chips.match(/"[^"]*"/g) ?? []).filter(s => /[[\]{}]/.test(s))).toEqual([]); expect(chips).not.toMatch(/gluten|allerg/i)
  })
})

describe('the staff stock app', () => {
  const app = code('src/app/inventory/[slug]/page.tsx')
  it('no tool on the home screen does nothing', () => expect(app).toMatch(/visible_tiles\.filter\(t => t\.route !== 'home' \|\| t\.id === 'stock_value'\)/))
  it('a count is blind until it is recorded', () => { expect(app).not.toMatch(/Aria expects <b/); expect(app).not.toMatch(/expect \{m\.on_hand\}/) })
  it('every quantity can be typed', () => expect(app.match(/<QtyNumber /g)?.length).toBe(6))
  it('the sign-in says why it refused, not always "Incorrect PIN"', () => expect(app).toMatch(/setPinErr\(typeof d\.error === 'string' \? d\.error/))
})

describe('community links', () => {
  it('a shop, a post, a reel and a live show open for anyone; personal pages still ask first', async () => {
    const { opensForAnyone } = await import('@/app/community/open-pages')
    for (const p of ['/community/corner-cellars', '/community/corner-cellars/leaderboard', '/community/posts/abc', '/community/reels', '/community/live/abc']) expect(opensForAnyone(p), p).toBe(true)
    for (const p of ['/community', '/community/me', '/community/saved', '/community/create', '/community/dm/abc', '/community/live/broadcast', '/community/market/chats', '/community/notifications']) expect(opensForAnyone(p), p).toBe(false)
  })
})

it('the privacy policy and the terms are dark words on a page of their own light colour', () => {
  // The site behind them is nearly black, and neither named a background: both could not be read at all.
  for (const f of ['privacy', 'terms']) expect(code(`src/app/${f}/page.tsx`), f).toMatch(/<div style=\{\{[^}]*background: '#ffffff'[^}]*color: '#1a1a2e'/)
})

describe('the chat on the shop\'s own website', () => {
  const embed = code('src/app/api/public/widget/embed/[api_key]/route.ts'), old = code('public/widget.js')
  it('words on the shop colour are white, or dark when the colour is pale', async () => {
    const { inkOn } = await import('@/lib/widget/ink')
    expect(['#1D9E75', '#2D5240', '#000', '#f5d76e', '#fff', '#d9f54eff'].map(inkOn)).toEqual(['#ffffff', '#ffffff', '#ffffff', '#111111', '#111111', '#111111'])
  })
  it('the message box does not make an iPhone zoom in', () => { expect(embed).toMatch(/#aria-w-input\{[^}]*font-size:16px/); expect(old).toMatch(/\.input\{[^}]*font-size:16px/) })
  it('a message that got no answer goes back in the box', () => expect(embed.match(/failed\(text, '/g)?.length).toBe(2))
})

describe('links that lead nowhere say so', () => {
  it('an address with no shop shows no tabs and no way back to a menu that is not there', () => { const s = code('src/app/[slug]/not-found.tsx'); expect(s).toMatch(/\{known && slug && \(\s*<CxTabBar/); expect(s).toMatch(/\{known && <a/) })
  it('the community page offers rewards only where the shop has them', () => { expect(code('src/app/community/[slug]/page.tsx').match(/profile\.rewards_open !== false\) &&/g)?.length).toBe(2); expect(code('src/app/community/[slug]/leaderboard/page.tsx')).toMatch(/\(yourStatus \|\| rewardsOpen\) &&/) })
})
