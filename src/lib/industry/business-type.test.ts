/**
 * POS-1 — the business type is read ONE way, sets defaults only, and every screen saves a value the database accepts.
 * This file is also the rail: the last block goes red when a POS file grows its own list of types again.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'
import {
  BUSINESS_TYPES, BUSINESS_TYPE_INFO, POS_FEATURE_KEYS, STORED_INDUSTRIES, TYPE_CHOICES, businessType, featureOn, isTypeMissing,
  readFeatureChoices, storedIndustryFor, tillServesFood, type BusinessType, type PosFeature,
} from './business-type'
import { resolveProductIndustry } from './registry'
import { filterNavByIndustry, normalizeIndustry } from '@/components/pos/sidebar-nav'
import { defaultLayoutForBusiness } from '@/lib/terminal/layouts'
import { getIndustryIdentity } from '@/lib/pos/industry-theme'
import { servesFood } from '@/lib/pos/kitchen-text'
import { pickTemplate } from '@/components/terminal/product-shape'

const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ from: (t: string) => h.db.client.from(t), auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) } }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t) } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f, withBusinessContext: (_n: string, f: unknown) => f, setSentryContext: () => {} }))
import { PATCH as setFeature, GET as getFeatures } from '@/app/api/pos/features/route'
import { PATCH as savePolicies } from '@/app/api/pos/enterprise-policies/route'
import { PATCH as saveBusiness } from '@/app/api/settings/business/route'

const root = join(__dirname, '../../..')
/** businesses_industry_check, as the live database returned it on 23 Dec 2026. Read it again before changing this. */
const LIVE_CHECK = "CHECK ((industry = ANY (ARRAY['retail'::text, 'cafe'::text, 'restaurant'::text, 'tradie'::text, 'realestate'::text, 'salon'::text, 'visa'::text, 'gym'::text, 'professional'::text, 'warehouse'::text, 'bakery'::text, 'liquor'::text, 'convenience'::text, 'grocery'::text, 'clothing'::text, 'gift'::text, 'pharmacy'::text, 'electronics'::text, 'beauty'::text, 'other'::text])))"
const accepted = new Set(Array.from(LIVE_CHECK.matchAll(/'([a-z]+)'::text/g)).map(m => m[1]))

describe('one reading of the type', () => {
  it('knows exactly the values the database accepts, and every POS type is one of them', () => {
    expect(new Set(STORED_INDUSTRIES)).toEqual(accepted)
    for (const t of BUSINESS_TYPES) expect(accepted.has(t)).toBe(true)
    expect(TYPE_CHOICES.map(t => t.key)).toEqual([...BUSINESS_TYPES])
  })
  it('no type is general retail, everywhere: the till, the menu, the product form, the layout', () => {
    for (const none of [null, undefined, '', '  ']) {
      expect(businessType(none)).toBe('retail'); expect(isTypeMissing(none)).toBe(true)
      expect(normalizeIndustry(none)).toBe('other'); expect(resolveProductIndustry(none)).toBe('retail')
      expect(defaultLayoutForBusiness(none as never)).toBe('grid'); expect(servesFood(none)).toBe(false)
    }
    expect(businessType('other')).toBe('retail'); expect(businessType('professional')).toBe('retail'); expect(isTypeMissing('other')).toBe(false)
  })
  it('a bottle shop saved as "liquor" is a bottle shop (it got the general retail product form)', () => {
    expect(resolveProductIndustry('liquor', 'Retail Store')).toBe('liquor'); expect(resolveProductIndustry('liquor', '')).toBe('liquor')
    expect(resolveProductIndustry('retail', 'liquor')).toBe('liquor'); expect(resolveProductIndustry('clothing')).toBe('fashion')
    expect(resolveProductIndustry('retail', 'craft beer')).toBe('retail'); expect(resolveProductIndustry('grocery')).toBe('retail')
  })
  it('reads what older screens saved', () => {
    expect(businessType('Bottle shop / Liquor')).toBe('liquor'); expect(businessType('Café / Coffee')).toBe('cafe'); expect(businessType('Grocery')).toBe('grocery')
  })
  it('the lists that moved here say what they said before', () => {
    expect(['liquor', 'convenience', 'bakery', 'cafe', 'restaurant', 'other', 'anything'].map(defaultLayoutForBusiness)).toEqual(['grid', 'grid', 'shelf', 'search-first', 'search-first', 'grid', 'grid'])
    expect(BUSINESS_TYPES.filter(t => servesFood(t))).toEqual(['cafe', 'restaurant', 'bakery'])
    expect(getIndustryIdentity('liquor')).toMatchObject({ key: 'liquor', label: 'Liquor', accent: '#6B2737', mode: 'Age-checked scan & sell' })
    expect(getIndustryIdentity('retail')).toMatchObject({ key: 'retail', label: 'Retail' }); expect(getIndustryIdentity('warehouse').label).toBe('Warehouse')
    expect(getIndustryIdentity(null).key).toBe('other')
  })
})

/** The menu lists as they were written out by hand before this change ('other' was general retail). */
const WAS: Record<string, string[]> = {
  Laybys: ['liquor', 'clothing', 'gift', 'electronics', 'other'], 'Split Groups': ['cafe', 'restaurant', 'bakery'], 'Kitchen (Expo)': ['cafe', 'restaurant', 'bakery'],
  'Recipes & Costing': ['cafe', 'restaurant', 'bakery'], 'Waste Log': ['cafe', 'restaurant', 'bakery', 'grocery', 'convenience', 'pharmacy'],
  'Expiry Tracking': ['bakery', 'pharmacy', 'convenience', 'grocery', 'cafe', 'restaurant'], 'Shelf Tickets': ['liquor', 'convenience', 'grocery', 'clothing', 'gift', 'pharmacy', 'electronics', 'other'],
  'Sale Keys': ['cafe', 'restaurant', 'bakery'], Modifiers: ['cafe', 'restaurant', 'bakery'], 'Kitchen Stations': ['cafe', 'restaurant', 'bakery'], Surcharging: ['cafe', 'restaurant', 'bakery'],
  'Future Prices': ['liquor', 'grocery', 'convenience', 'pharmacy'], 'EOD Markdown': ['bakery', 'grocery', 'convenience', 'cafe'], 'Production Plan': ['bakery', 'cafe', 'restaurant'],
  'Fitting Rooms': ['clothing', 'beauty'], 'Mobile Scanner': ['liquor', 'convenience', 'grocery', 'clothing', 'gift', 'pharmacy', 'electronics', 'other'],
}
const shown = (type: BusinessType, choices = {}) => new Set(filterNavByIndustry(normalizeIndustry(type), choices).flatMap(s => s.items.map(i => i.label)))

describe('defaults, never locks', () => {
  it('each type starts with the same menu it had', () => {
    for (const t of BUSINESS_TYPES) for (const [label, types] of Object.entries(WAS)) {
      expect([t, label, shown(t).has(label)]).toEqual([t, label, types.includes(t === 'retail' ? 'other' : t)])
    }
  })
  it('the owner\'s choice wins both ways, on the menu and on the till', () => {
    expect(featureOn('liquor', 'kitchen')).toBe(false); expect(featureOn('liquor', 'kitchen', { kitchen: true })).toBe(true)
    expect(featureOn('cafe', 'kitchen')).toBe(true); expect(featureOn('cafe', 'kitchen', { kitchen: false })).toBe(false)
    expect(shown('liquor').has('Kitchen (Expo)')).toBe(false); expect(shown('liquor', { kitchen: true }).has('Kitchen (Expo)')).toBe(true)
    expect(shown('cafe', { recipes: false }).has('Recipes & Costing')).toBe(false)
    expect(tillServesFood('retail')).toBe(false); expect(tillServesFood('retail', { tables: true })).toBe(true)
    expect(tillServesFood('cafe', { tables: false, kitchen: false, modifiers: false })).toBe(false)
    for (const f of POS_FEATURE_KEYS) for (const t of BUSINESS_TYPES) expect(featureOn(t, f, { [f]: !BUSINESS_TYPE_INFO[t].on.includes(f) })).toBe(!BUSINESS_TYPE_INFO[t].on.includes(f))
  })
  it('a bottle shop starts new items as 18+; nothing else does', () => expect(BUSINESS_TYPES.filter(t => featureOn(t, 'age_check'))).toEqual(['liquor']))
  it('ignores stored choices that are not a yes or no for a known feature', () => {
    expect(readFeatureChoices({ pos_features: { kitchen: true, laybys: 'yes', nonsense: true } })).toEqual({ kitchen: true }); expect(readFeatureChoices(null)).toEqual({})
  })
})

describe('an item with no photo', () => {
  const draw = (name: string, kind: BusinessType, more = {}) => pickTemplate({ id: 'p', name, ...more } as never, kind)
  it('is a beer bottle only in a bottle shop', () => {
    expect(draw('Banana Bread', 'liquor')).toBe('beer-longneck'); expect(BUSINESS_TYPES.filter(t => t !== 'liquor').map(t => draw('Banana Bread', t))).toEqual(Array(11).fill('generic'))
  })
  it('a café\'s flat white is not white wine and its Americano is not a can; a bottle the owner set is still a bottle', () => {
    expect(draw('Flat White', 'cafe', { category: 'Flat White' })).toBe('generic'); expect(draw('Americano', 'cafe')).toBe('generic')
    expect(draw('Flat White', 'liquor', { category: 'White wine' })).toBe('wine-burgundy'); expect(draw('Cola', 'cafe', { container_type: 'can' })).toBe('can-355')
    expect(draw('Shiraz', 'grocery')).toBe('wine-bordeaux')
  })
  it('in a shop a word counts only as a whole word', () => {
    for (const n of ['Americano Beans', 'Ginger Nuts', 'Cabbage', 'Pecan Pie', 'Energy Bar', 'Winegum Mix']) expect([n, draw(n, 'grocery')]).toEqual([n, 'generic'])
    expect(draw('Kettle', 'retail', { category: 'Whitegoods' })).toBe('generic')
    expect(draw('Baked Beans Can', 'grocery')).toBe('can-355'); expect(draw('Pinot Grigio', 'convenience')).toBe('wine-burgundy'); expect(draw('Gin 700ml', 'retail')).toBe('spirit-wide')
  })
})

describe('every choice saves a value the database accepts', () => {
  const list = (file: string, name: string) => Array.from((new RegExp(`const ${name} = \\[([^\\]]+)\\]`).exec(readFileSync(join(root, file), 'utf8')) ?? ['', ''])[1].matchAll(/'([^']+)'/g)).map(m => m[1])
  it('sign-up: the product types and the six service types (those were all refused)', () => {
    const product = list('src/app/onboarding/page.tsx', 'INDUSTRIES'), service = list('src/app/onboarding/page.tsx', 'SERVICE_INDUSTRIES')
    expect(product.length).toBe(8); expect(service.length).toBe(6)
    for (const c of [...product, ...service]) expect([c, accepted.has(storedIndustryFor(c).industry ?? '')]).toEqual([c, true])
    expect(storedIndustryFor('swim school')).toEqual({ industry: 'professional', changed: true }); expect(storedIndustryFor('fitness / studio').industry).toBe('gym')
    expect(storedIndustryFor('liquor')).toEqual({ industry: 'liquor', changed: false }); expect(storedIndustryFor('')).toEqual({ industry: null, changed: false })
    expect(readFileSync(join(root, 'src/app/api/onboarding/submit/route.ts'), 'utf8')).toContain('industry: chosen.industry')
  })
  it('the POS setup screen offers the one list, and saves to a route that exists', () => {
    const page = readFileSync(join(root, 'src/app/pos/setup/welcome/page.tsx'), 'utf8')
    expect(page).toContain('TYPE_CHOICES.map'); expect(page).not.toContain("'Bottle shop / Liquor'"); expect(page).not.toContain("'/api/pos/setup'")
  })
})

describe('the routes', () => {
  const ctx = () => ({ supabase: h.db.client, businessId: 'b1', userId: 'u1' })
  const row = () => h.db.tables.businesses[0]
  const call = async (f: unknown, body?: unknown) => { const r = await (f as (r: Request, c: unknown, x: unknown) => Promise<Response>)(new Request('http://t', body === undefined ? {} : { method: 'PATCH', body: JSON.stringify(body) }), {}, ctx()); return { status: r.status, body: await r.json() } }
  beforeEach(() => { h.db = memoryDb({ user_active_business: [{ user_id: 'u1', business_id: 'b1' }], businesses: [{ id: 'b1', user_id: 'u1', is_active: true, industry: 'liquor', industry_subtype: null, enterprise_policies: { max_discount_pct: 10 } }] }) })
  const on = (r: { body: { features: Array<{ key: string; on: boolean }> } }, k: PosFeature) => r.body.features.find(f => f.key === k)!.on

  it('a switch is kept beside the other policies, and only while it differs from the type', async () => {
    expect(on(await call(getFeatures), 'kitchen')).toBe(false)
    expect(on(await call(setFeature, { feature: 'kitchen', on: true }), 'kitchen')).toBe(true)
    expect(row().enterprise_policies).toEqual({ max_discount_pct: 10, pos_features: { kitchen: true } })
    await call(setFeature, { feature: 'kitchen', on: false }); expect(row().enterprise_policies).toEqual({ max_discount_pct: 10, pos_features: {} })
    expect((await call(setFeature, { feature: 'nonsense', on: true })).status).toBe(400)
  })
  it('saving the other policies does not wipe the switches', async () => {
    await call(setFeature, { feature: 'kitchen', on: true }); await call(savePolicies, { max_discount_pct: 20 })
    expect(row().enterprise_policies).toEqual({ max_discount_pct: 20, pos_features: { kitchen: true } })
  })
  it('an older label is saved as its type, and words the database would refuse are saved as general retail', async () => {
    const save = (industry: unknown) => (saveBusiness as (r: Request) => Promise<Response>)(new Request('http://t', { method: 'PATCH', body: JSON.stringify({ industry }) }))
    expect((await save('Café / Coffee')).status).toBe(200); expect(row().industry).toBe('cafe')
    expect((await save('grocery')).status).toBe(200); expect(row().industry).toBe('grocery')
    expect((await save('Bottle shop / Liquor')).status).toBe(200); expect(row().industry).toBe('liquor')
    expect((await save('something nobody listed')).status).toBe(200); expect(row().industry).toBe('retail')
    expect((await save('   ')).status).toBe(400)
  })
})

describe('rail: the POS keeps no list of types of its own', () => {
  // A new entry here needs a reason. The number for a file may only go down.
  const ALLOWED: Record<string, number> = {
    'src/components/pos/sidebar-nav.ts': 7, // the Industry type's own members
    'src/lib/pos/auto-fetch-image.ts': 5, // picture search words per type
    'src/components/pos/ProductCard.tsx': 1, 'src/app/pos/(fullscreen)/terminal/page.tsx': 1, // an icon; the café first-run stock offer
    'src/app/pos/(fullscreen)/terminal-next/page.tsx': 1, // the same line, in the trial copy of the till; goes when that page does
    'src/app/api/pos/seed-cafe-products/route.ts': 1, 'src/app/api/pos/cafe/seed-modifiers/route.ts': 1, // café starter stock is for cafés
    'src/app/api/pos/product-intelligence/route.ts': 1, 'src/app/api/pos/cart-intelligence/route.ts': 1, // the word 'liquor' as a category
  }
  const files: string[] = []
  const walk = (d: string) => { for (const f of readdirSync(join(root, d))) { const p = d + '/' + f; if (statSync(join(root, p)).isDirectory()) walk(p); else if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) files.push(p) } }
  for (const d of ['src/app/pos', 'src/components/pos', 'src/lib/pos', 'src/lib/terminal', 'src/app/api/pos']) walk(d)
  it('no POS file names business types outside the allowed few', () => {
    const found: Record<string, number> = {}
    for (const f of files) { const n = readFileSync(join(root, f), 'utf8').split('\n').filter(l => /'(cafe|liquor|restaurant|bakery|convenience|grocery)'/.test(l)).length; if (n) found[f] = n }
    expect(files.length).toBeGreaterThan(300)
    for (const [f, n] of Object.entries(found)) expect([f, n <= (ALLOWED[f] ?? 0)]).toEqual([f, true])
  })
})
