/** MS-GUEST — a challenge never asks for, shows or counts alcohol or anything else 18+. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, prompt: '', reply: [] as unknown[], points: 0 }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: async (_n: string, a: { points?: number }) => { h.points += a.points ?? 0; return { data: null, error: null } } } }))
vi.mock('@/lib/aria/grounded', () => ({ runActionPlanner: async (p: { userPrompt: string }) => { h.prompt = p.userPrompt; return { data: { challenges: h.reply } } } }))
import { evaluateChallenges, generateChallengesForMember } from './challenges'
import { blockedTargets, keptBack, mayBeShown } from './challenge-items'

const B = '11111111-1111-4111-8111-111111111111', ME = '22222222-2222-4222-8222-222222222222', iso = (d: number) => new Date(Date.now() + d * 864e5).toISOString()
const item = (id: string, name: string, shelf: string, o: object = {}) => ({ id, business_id: B, name, category_id: shelf, pos_categories: { name: shelf }, is_age_restricted: false, age_restricted: false, alcohol_percentage: null, ...o })
const line = (id: string, product_id: string | null, product_name: string, quantity: number, line_total = 10) => ({ id, business_id: B, customer_id: ME, sale_id: 's' + id, product_id, product_name, quantity, line_total, unit_price: 1, created_at: iso(-1) })
const ch = (id: string, target_item: string | null, o: object = {}) => ({ id, business_id: B, customer_id: ME, title: id, target_metric: target_item ? 'item_count' : 'visit_count', target_item, target_count: 2, progress: 1, reward_points: 50, status: 'active', starts_at: iso(-2), expires_at: iso(5), created_at: iso(-2), ...o })
const rows = (t: string) => h.db.tables[t] as Array<Record<string, unknown>>
beforeEach(() => { h.prompt = ''; h.reply = []; h.points = 0; h.db = schemaDb({
  pos_categories: [{ id: 'Snacks', business_id: B, name: 'Snacks' }, { id: 'Fridge', business_id: B, name: 'Fridge' }, { id: 'Wine', business_id: B, name: 'Wine' }],
  pos_products: [item('lager', 'Lager', 'Fridge', { alcohol_percentage: 4.5 }), item('red', 'House Shiraz', 'Wine'), item('smokes', 'Blue 20s', 'Snacks', { is_age_restricted: true }), item('cola', 'Cola', 'Fridge'), item('chips', 'Chips', 'Snacks'), item('mix1', 'House Special', 'Snacks', { is_age_restricted: true }), item('mix2', 'House Special', 'Snacks')],
  pos_sale_items: [line('1', 'lager', 'Lager', 20), line('2', 'red', 'House Shiraz', 9), line('3', 'smokes', 'Blue 20s', 9), line('4', 'chips', 'Chips', 4), line('5', 'lager', 'Old Lager Name', 3)],
  loyalty_challenges: [], pos_customers: [], pos_loyalty_transactions: [],
}) })

describe('making one', () => {
  it('the model never hears of an 18+ item, and one it names anyway is thrown away', async () => {
    h.reply = [{ item: 'Lager', count: 2 }, { item: 'Chips', count: 2 }]; await generateChallengesForMember(ME, B, null, 50)
    expect(h.prompt).toContain('Chips'); expect(h.prompt).not.toMatch(/Lager|Shiraz|Blue 20s/); expect(rows('loyalty_challenges').map(r => r.target_item)).toEqual(['Chips', null])
  })
  it('somebody who only buys drinks is asked to visit, with no model call', async () => { h.db.tables.pos_sale_items = [line('1', 'lager', 'Lager', 20)]; await generateChallengesForMember(ME, B, null, 50); expect(h.prompt).toBe(''); expect(rows('loyalty_challenges').map(r => r.target_metric)).toEqual(['visit_count']) })
  it('items that cannot be checked are not asked for', async () => { h.db.fail['pos_products:select'] = 'down'; await generateChallengesForMember(ME, B, null, 50); expect(rows('loyalty_challenges').map(r => r.target_item ?? null)).toEqual([null]) })
  it('an old one on beer does not stop a new one', async () => { rows('loyalty_challenges').push(ch('beer', 'Lager')); expect((await generateChallengesForMember(ME, B, null, 50)).created).toBeGreaterThan(0) })
})
describe('showing one', () => {
  it('hides alcohol, other 18+ items, a shelf that is all drink, a renamed beer and an item nobody can find; keeps the rest', async () => {
    const all = ['Lager', 'House Shiraz', 'Blue 20s', 'Wine', 'Old Lager Name', 'Ghost', 'Chips', 'Fridge', 'House Special', null].map((t, i) => ch('c' + i, t))
    expect((await mayBeShown(B, all)).map(c => c.target_item)).toEqual(['Chips', 'Fridge', 'House Special', null])
    h.db.fail['pos_products:select'] = 'down'; expect((await mayBeShown(B, all)).map(c => c.target_item)).toEqual([null])
  })
  it('the owner is told which, and that it could not be checked when it could not', async () => {
    h.db.tables.loyalty_challenges = [ch('a', 'Lager'), ch('b', 'Lager'), ch('c', 'Chips'), ch('d', 'House Shiraz', { status: 'claimed' })]
    expect(await keptBack(B)).toEqual([{ item: 'Lager', count: 2 }]); h.db.fail['pos_products:select'] = 'down'; expect(await keptBack(B)).toBeNull()
  })
})
describe('counting', () => {
  it('a beer challenge does not move or pay; a shelf with both kinds counts the others only', async () => {
    h.db.tables.loyalty_challenges = [ch('beer', 'Lager'), ch('fridge', 'Fridge', { target_count: 5 })]; rows('pos_sale_items').push(line('6', 'cola', 'Cola', 3))
    await evaluateChallenges(ME, B); expect(rows('loyalty_challenges').map(r => [r.id, r.progress, r.status])).toEqual([['beer', 1, 'active'], ['fridge', 3, 'active']]); expect(h.points).toBe(0)
  })
  it('a spending challenge leaves 18+ items out; an ordinary one still pays once', async () => {
    h.db.tables.loyalty_challenges = [ch('spend', null, { target_metric: 'spend', target_count: 30 }), ch('chips', 'Chips')]
    await evaluateChallenges(ME, B); await evaluateChallenges(ME, B); expect(rows('loyalty_challenges').map(r => [r.progress, r.status])).toEqual([[10, 'active'], [2, 'claimed']]); expect(h.points).toBe(50)
  })
  it('a name sold both ways is allowed', async () => { expect([...await blockedTargets(B, ['House Special', 'Lager'])]).toEqual(['Lager']) })
})
