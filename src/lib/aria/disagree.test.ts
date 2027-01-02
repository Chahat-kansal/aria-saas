import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

// S8c + S1-2 — real reader, real answer, over a database that answers like the live one.
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, till: 812.4 }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueSnapshot: async (_b: string, date: string) => ({ date, revenue: h.till, transaction_count: 3 }) }))
const { claimsFrom, findDisagreements, readDisagreements, settle } = await import('./disagree')
const { originsOf } = await import('./rule-origin')
const { createHouseRule, editHouseRule } = await import('./house-rules')

const NOW = new Date('2027-01-05T01:00:00Z'), ago = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString()
const reorder = (qty: number, x: object = {}) => ({ id: 'r1', business_id: 'a', agent_type: 'reorder', status: 'pending', created_at: ago(2), expires_at: null, reasoning: 'Selling 3 a day.', decision_data: { lines: [{ product_id: 'milk', product_name: 'Oat milk', qty }] }, ...x })
const price = (id: string, suggested_price: number, x: object = {}) => ({ id, business_id: 'a', agent_type: 'pricing', status: 'pending', created_at: ago(3), expires_at: null, reasoning: 'Costs went up.', decision_data: { product_id: 'latte', product_name: 'Latte', suggested_price }, ...x })
const draft = (qty: number, x: object = {}) => ({ id: 'd1', business_id: 'a', draft_type: 'ai_generated', status: 'pending_approval', supplier_name: 'Milk Co', items: [{ product_id: 'milk', product_name: 'Oat milk', suggested_qty: qty }], aria_reasoning: 'Par is 30.', created_at: ago(1), ...x })
const act = (id: string, title: string, x: object = {}) => ({ id, business_id: 'a', agent_type: 'menu_engineering', status: 'pending', title, description: null, reasoning: null, action_data: {}, outlet_id: null, created_at: ago(4), expires_at: null, ...x })
beforeEach(() => { h.till = 812.4; h.db = schemaDb({ agent_decisions: [], aria_autopilot_actions: [], purchase_order_drafts: [], agent_settings: [], pos_daily_briefings: [], aria_business_memory: [], aria_conversations: [] } as never) })
const read = async () => (await readDisagreements('a', NOW)).items

describe('what counts as two answers', () => {
  it('two order amounts for one product: both shown, each with its source and its reason', async () => {
    h.db.tables.agent_decisions = [reorder(12)]; h.db.tables.purchase_order_drafts = [draft(30)]
    const [d] = await read()
    expect(d.about).toBe('How many Oat milk to order')
    expect(d.claims.map(c => [c.source, c.says, c.why])).toEqual([['Weekly order for Milk Co', 'Order 30', 'Par is 30.'], ['Reorder agent', 'Order 12', 'Selling 3 a day.']])
  })
  it('a draft that belongs to the card is the same answer, and so is nearly the same amount', async () => {
    h.db.tables.agent_decisions = [reorder(12, { decision_data: { draft_id: 'd1', lines: [{ product_id: 'milk', product_name: 'Oat milk', qty: 12 }] } })]; h.db.tables.purchase_order_drafts = [draft(30)]
    expect(await read()).toEqual([])
    h.db.tables.agent_decisions = [reorder(29)]; expect(await read()).toEqual([])
  })
  it('prices, opposite advice about one product, and opposite advice about hours', async () => {
    h.db.tables.agent_decisions = [price('p1', 5.5)]
    h.db.tables.aria_autopilot_actions = [
      act('m1', 'Drop the price of the latte', { action_data: { product_id: 'latte', product_name: 'Latte', suggested_price: 4.5 } }), act('m2', 'Raise the price of the latte', { agent_type: 'clv', action_data: { product_id: 'latte', product_name: 'Latte' } }),
      act('s1', 'Cut two hours from the Tuesday roster', { agent_type: 'labour_optimisation' }), act('s2', 'Add a shift on Tuesday: the roster is short', { agent_type: 'flash_revenue' }),
    ]
    expect((await read()).map(d => d.measure + ': ' + d.about).sort()).toEqual(['advice: Staff hours', 'advice: What to do with Latte', 'price: The price of Latte'])
  })
  it('one part changing its own mind is not a disagreement; nor is another product, or another shop', async () => {
    h.db.tables.agent_decisions = [price('p1', 5.5), price('p2', 4.5, { created_at: ago(30) }), price('p3', 9, { business_id: 'b', agent_type: 'reorder' })]
    expect(await read()).toEqual([])
    expect(findDisagreements(claimsFrom({ agents: [price('p1', 5.5)], decisions: [act('m', 'x', { action_data: { product_id: 'mocha', suggested_price: 4 } })], drafts: [] }))).toEqual([])
  })
  it('the brief’s takings beside the till’s; the same figure says nothing', async () => {
    h.db.tables.pos_daily_briefings = [{ id: 'b1', business_id: 'a', briefing_date: '2027-01-05', briefing_type: 'morning', yesterday_revenue: 700, generated_at: ago(5), summary: 'x' }]
    const [d] = await read()
    expect(d.about).toBe('Takings for 4/1'); expect(d.claims.map(c => c.source + ' ' + c.says).sort()).toEqual(['This morning’s brief $700.00', 'Your till $812.40'])
    h.till = 700.5; expect(await read()).toEqual([])
  })
  it('a part that cannot be read is named', async () => {
    h.db.fail['agent_decisions:select'] = 'down'; expect((await readDisagreements('a', NOW)).not_read).toEqual(['the agents’ cards'])
  })
})

describe('settling', () => {
  it('a price: the other is put away with the reason, the chosen one still waits, and it is not asked again', async () => {
    h.db.tables.agent_decisions = [price('p1', 5.5)]; h.db.tables.aria_autopilot_actions = [act('m1', 'Latte', { action_data: { product_id: 'latte', product_name: 'Latte', suggested_price: 4.5 } })]
    const [d] = await read()
    expect(await settle('a', 'owner', d.key, 'agent:p1', NOW)).toEqual({ ok: true, put_away: 1 })
    expect(h.db.tables.aria_autopilot_actions[0]).toMatchObject({ status: 'dismissed', resolved_by: 'owner', outcome_note: 'You settled “The price of Latte” another way: Charge $5.50 (Pricing agent)' })
    expect(h.db.tables.agent_decisions[0].status).toBe('pending') // picking is not approving
    expect(await read()).toEqual([])
  })
  // M11P2 — was: both orders stayed whole, so the item could be ordered twice.
  it('an order: only that item comes off the other one, and the rest of it still waits', async () => {
    const two = { decision_data: { total_cost: 30, lines: [{ product_id: 'milk', product_name: 'Oat milk', qty: 12, unit_cost: 2, total: 24 }, { product_id: 'sugar', product_name: 'Sugar', qty: 3, unit_cost: 2, total: 6 }] } }
    h.db.tables.agent_decisions = [reorder(12, two)]; h.db.tables.purchase_order_drafts = [draft(30)]
    const [d] = await read(); expect(await settle('a', 'owner', d.key, 'draft:d1', NOW)).toEqual({ ok: true, put_away: 1 })
    expect(h.db.tables.agent_decisions[0]).toMatchObject({ status: 'pending', decision_data: { total_cost: 6, lines: [{ product_id: 'sugar' }] } })
    expect(h.db.tables.purchase_order_drafts[0].items).toHaveLength(1); expect(await read()).toEqual([])
  })
  it('an order with nothing left is put away, and a draft beside the card is changed with it', async () => {
    h.db.tables.agent_decisions = [reorder(12)]; h.db.tables.purchase_order_drafts = [draft(30)]
    let [d] = await read(); await settle('a', 'owner', d.key, 'draft:d1', NOW)
    expect(h.db.tables.agent_decisions[0].status).toBe('rejected')
    h.db.tables.agent_decisions = [reorder(12)]; h.db.tables.agent_settings = []
    ;[d] = await read(); await settle('a', 'owner', d.key, 'agent:r1', NOW)
    expect([h.db.tables.agent_decisions[0].status, h.db.tables.purchase_order_drafts[0].status]).toEqual(['pending', 'cancelled'])
  })
  it('one that has changed since is not settled blind', async () => {
    h.db.tables.agent_decisions = [price('p1', 5.5)]; h.db.tables.aria_autopilot_actions = [act('m1', 'Latte', { action_data: { product_id: 'latte', suggested_price: 4.5 } })]
    const [d] = await read(); h.db.tables.agent_decisions[0].status = 'approved'
    expect(await settle('a', 'owner', d.key, 'agent:p1', NOW)).toMatchObject({ ok: false, status: 409 })
    expect(h.db.tables.aria_autopilot_actions[0].status).toBe('pending')
  })
})

describe('where a house rule came from', () => {
  it('the chat, by name; a deleted chat says so; setup and typed say that; a reworded rule keeps its chat', async () => {
    h.db.tables.aria_conversations = [{ id: 'c1', business_id: 'a', title: 'Coffee prices', user_id: 'o', deleted_at: null }, { id: 'c2', business_id: 'a', title: 'Old', user_id: 'o', deleted_at: ago(1) }, { id: 'c3', business_id: 'b', title: 'THEIRS', user_id: 'z', deleted_at: null }]
    const make = async (content: string, x: object = {}) => { const r = await createHouseRule({ businessId: 'a', content, ...x }); return r.ok ? r.id : '' }
    const [chat, gone, setup, typed, theirs] = [await make('Never discount coffee', { conversationId: 'c1' }), await make('x', { conversationId: 'c2' }), await make('y', { sourceType: 'onboarding' }), await make('z'), await make('w', { conversationId: 'c3' })]
    const o = await originsOf('a', [chat, gone, setup, typed, theirs])
    expect(o[chat]).toMatchObject({ kind: 'chat', conversation_id: 'c1', title: 'Coffee prices' })
    expect(o[gone]).toMatchObject({ kind: 'chat', conversation_id: null, title: null })
    expect([o[setup].kind, o[typed].kind]).toEqual(['setup', 'typed']); expect(o[theirs].title).toBeNull()
    const e = await editHouseRule({ businessId: 'a', ruleId: chat, newContent: 'Never discount any coffee' })
    expect((await originsOf('a', [e.ok ? e.id : '']))[e.ok ? e.id : ''].conversation_id).toBe('c1')
    // A manager looking sees that it was the owner's chat, not what the owner called it.
    expect((await originsOf('a', [chat], 'manager'))[chat]).toMatchObject({ other: true, title: null, conversation_id: null })
  })
})
