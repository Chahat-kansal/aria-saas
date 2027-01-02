/** MS-GROW 1 — M204, M180b, M180d: a draft only when the till shows something real, never posted by itself, never about alcohol; sales "around" a post. */
import { readFileSync } from 'fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, slow: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/slow-day', () => ({ computeSlowDay: async () => h.slow }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { aroundPost } from './around-post'
import { isTillDraft, pickDraft, tagFor, type DraftFacts } from './till-draft'
import { makeTillDraft, runTillDrafts } from './till-draft-store'

const B = '11111111-1111-4111-8111-111111111111', NOW = new Date('2027-01-08T22:00:00Z') // Saturday 9 Jan, 9 am in Melbourne
const YES = '2027-01-08', WEEKS = ['2027-01-01', '2026-12-25', '2026-12-18', '2026-12-11']
const line = (p: string, day: string, q: number, status = 'completed') => ({ product_id: p, quantity: q, returned_quantity: 0, pos_sales: { created_at: day + 'T01:00:00Z', status, business_id: B } })
const item = (id: string, o = {}) => ({ id, business_id: B, name: id, image_url: null, is_active: true, deleted_at: null, track_stock: false, track_inventory: false, stock_quantity: null, show_online: true, category: 'Food', is_age_restricted: false, age_restricted: false, alcohol_percentage: null, pos_categories: null, ...o })
const posts = () => h.db.tables.social_posts as Array<Record<string, unknown>>
const busy = (p: string, n: number) => [line(p, YES, n), ...WEEKS.map(d => line(p, d, 5))]
beforeEach(() => { h.slow = null; h.db = schemaDb({
  social_posts: [], agent_settings: [], pos_loyalty_transactions: [], pos_customers: [], pos_loyalty_config: [], businesses: [{ id: B, name: 'Sip', slug: 'sip' }],
  social_connections: [{ business_id: B, platform: 'facebook', is_active: true }], pos_products: [item('Banana bread'), item('Shiraz', { category: 'Wine' }), item('House Red', { is_age_restricted: true })], pos_sale_items: busy('Banana bread', 24),
}) })

describe('one draft from the till', () => {
  it('drafts about what sold far more than usual, as a pending draft with no time set, and the reason has the figures', async () => {
    expect(await makeTillDraft(B, NOW)).toMatchObject({ made: { kind: 'spike', subject: 'Banana bread' } })
    expect(posts()).toHaveLength(1); expect(posts()[0]).toMatchObject({ business_id: B, platform: 'facebook', status: 'draft', approval_status: 'pending' })
    expect(posts()[0].scheduled_for ?? null).toBeNull(); expect(posts()[0].aria_reasoning).toBe('24 Banana bread sold yesterday. The same day in the last 4 weeks averaged 5.')
    expect(posts()[0].caption).not.toMatch(/\$|\d/); expect(isTillDraft(posts()[0].industry_context as string)).toBe(true)
  })
  it('one a day, and the same thing not again for three weeks', async () => {
    await makeTillDraft(B, NOW); expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'today_done' }); posts()[0].industry_context = tagFor({ kind: 'spike', subject: 'Banana bread' }, '2027-01-02'); posts()[0].created_at = '2027-01-02T00:00:00Z'
    expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'nothing' })
  })
  it('two runs at once make one: the row is the shop and the day', async () => {
    await makeTillDraft(B, NOW); const id = posts()[0].id; h.db.tables.social_posts = []; await makeTillDraft(B, NOW); expect(posts()[0].id).toBe(id)
  })
  it('off is off, a switch that cannot be read is off, and no connected page means no draft', async () => {
    h.db.tables.agent_settings = [{ business_id: B, agent_type: 'social_drafts', enabled: false }]; expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'off' })
    h.db.tables.agent_settings = []; h.db.fail['agent_settings:select'] = 'down'; expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'off' }); h.db.fail = {}
    h.db.tables.social_connections = []; expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'not_connected' }); expect(posts()).toEqual([])
  })
  it('stops while three wait for the owner', async () => {
    h.db.tables.social_posts = [1, 2, 3].map(n => ({ id: 'd' + n, business_id: B, status: 'draft', industry_context: `till-draft|stock|x${n}|2027-01-0${n}`, created_at: `2027-01-0${n}T00:00:00Z` })); expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'waiting' })
  })
  it('never about alcohol or anything 18+, however much it sold or is left', async () => {
    h.db.tables.pos_sale_items = [...busy('Shiraz', 90), ...busy('House Red', 90)]; for (const p of h.db.tables.pos_products) Object.assign(p, { track_stock: true, stock_quantity: 900 })
    h.db.tables.pos_products.splice(0, 1); expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'nothing' })
  })
  it('a bill that was not completed is not a sale', async () => {
    h.db.tables.pos_sale_items = [line('Banana bread', YES, 24, 'draft'), line('Banana bread', YES, 24, 'voided'), ...WEEKS.map(d => line('Banana bread', d, 5))]; expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'nothing' })
  })
  it('a member passing a level, without naming them', async () => {
    h.db.tables.pos_sale_items = []; h.db.tables.pos_customers = [{ id: 'c1', business_id: B, name: 'Priya', points_balance: 1510 }]; h.db.tables.pos_loyalty_transactions = [{ business_id: B, customer_id: 'c1', points_delta: 40, type: 'earn', created_at: '2027-01-08T05:00:00Z' }]
    expect(await makeTillDraft(B, NOW)).toMatchObject({ made: { kind: 'tier', subject: 'gold' } }); expect(JSON.stringify(posts())).not.toContain('Priya')
    h.db.tables.social_posts = []; h.db.tables.pos_customers[0].points_balance = 1600; expect(await makeTillDraft(B, NOW)).toEqual({ made: null, why: 'nothing' })
  })
  it('a read that fails drafts nothing and is counted', async () => {
    h.db.fail['pos_sale_items:select'] = 'down'; expect(await runTillDrafts(NOW)).toEqual({ shops: 1, made: 0, failed: 1 }); expect(posts()).toEqual([])
  })
  it('nothing in it can approve, schedule or publish', () => {
    const src = readFileSync('src/lib/social/till-draft-store.ts', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); expect(src).not.toMatch(/scheduled_for|'(approved|scheduled|published)'|callModel|anthropic/i)
  })
})
describe('the owner’s list', () => {
  it('is told which drafts came from the till, by the list route the page reads', () => { const r = readFileSync('src/app/api/social/posts/route.ts', 'utf8'); expect(r).toMatch(/industry_context' as const/); expect(r).toContain('from_till: isTillDraft(industry_context)'); expect(readFileSync('src/app/dashboard/social/page.tsx', 'utf8')).toContain("post.from_till ? 'What your till showed:'") })
})
describe('the rules', () => {
  const f = (o: Partial<DraftFacts>): DraftFacts => ({ shop: 'Sip', url: 'https://x/sip', today: '2027-01-09', yesterday: YES, sameDays: WEEKS, items: [], span: 30, tier: null, quiet: null, lately: new Set(), ...o })
  const it1 = (sold: Record<string, number>, stock: number | null = null) => [{ id: 'a', name: 'Muffin', image_url: null, sold, stock, r18: false }], usual = Object.fromEntries(WEEKS.map(d => [d, 6]))
  it('needs three past days, twice the usual, and more than any of them', () => {
    expect(pickDraft(f({ items: it1({ ...usual, [YES]: 12 }) }))?.kind).toBe('spike'); expect(pickDraft(f({ items: it1({ ...usual, [YES]: 11 }) }))).toBeNull()
    expect(pickDraft(f({ items: it1({ ...usual, [WEEKS[0]]: 14, [YES]: 14 }) }))).toBeNull(); expect(pickDraft(f({ sameDays: WEEKS.slice(0, 2), items: it1({ ...usual, [YES]: 30 }) }))).toBeNull()
  })
  it('too much in stock: twelve weeks of it, and it does sell', () => {
    expect(pickDraft(f({ items: it1(usual, 100) }))).toMatchObject({ kind: 'stock', why: 'The stock record shows 100 Muffin. At the 24 sold in the last 30 days, that is about 18 weeks\' worth.' })
    expect(pickDraft(f({ items: it1(usual, 40) }))).toBeNull(); expect(pickDraft(f({ items: it1({}, 100) }))).toBeNull(); expect(pickDraft(f({ items: it1(usual, null) }))).toBeNull()
  })
  it('the quiet day is the last resort', () => expect(pickDraft(f({ quiet: { name: 'Sunday', avg: 100, overall: 300 } }))).toMatchObject({ kind: 'quiet', why: 'Sunday has taken the least over the last 28 days: $100.00 a day, against $300.00 across all days.' }))
})
describe('sales around a post', () => {
  const post = new Date('2027-01-08T16:20:00Z'), now = new Date('2027-01-09T09:00:00Z'), d = (date: string, n: number) => ({ date, by_hour: { 16: 999, 17: n, 19: n, 20: 999 } })
  it('the three full hours after it, beside the same hours in past weeks, worded as around', () => {
    const r = aroundPost(post, now, [d(YES, 100), d(WEEKS[0], 40), d(WEEKS[1], 50), d(WEEKS[2], 60)]); expect(r).toMatchObject({ ok: true, taken: 200, usual: 100, low: 80, high: 120, weeks: 3 })
    expect(r.says).toBe('$200.00 from 5 pm to 8 pm around this post. The same hours on the last 3 Fridays took $100.00 on average, from $80.00 to $120.00.'); expect(r.says).not.toMatch(/because|thanks to|brought|lift/i)
  })
  it('says when there is too little to go by, and when it is too soon', () => {
    expect(aroundPost(post, now, [d(YES, 100), d(WEEKS[0], 40), d(WEEKS[1], 50)])).toMatchObject({ ok: false, says: expect.stringContaining('Too few past Fridays') })
    expect(aroundPost(post, new Date('2027-01-08T19:59:00Z'), [])).toMatchObject({ ok: false, says: expect.stringContaining('Too soon') })
  })
  it('hours that run past midnight are read from the next day', () => expect(aroundPost(new Date('2027-01-08T22:30:00Z'), now, [{ date: YES, by_hour: { 23: 10 } }, { date: '2027-01-09', by_hour: { 0: 5, 1: 5 } }])).toMatchObject({ says: expect.stringContaining('$20.00 from 11 pm to 2 am') }))
})
