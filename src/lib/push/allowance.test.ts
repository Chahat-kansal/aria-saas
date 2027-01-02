import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

// V12 + C-D7 — the real decision writer, the real push path and the real order days; only the phone company is pretend.
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, buzz: [] as string[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), auth: { admin: { getUserById: async () => ({ data: null, error: null }) } } } }))
vi.mock('web-push', () => ({ default: { setVapidDetails: () => {}, sendNotification: async (_s: unknown, p: string) => { h.buzz.push((JSON.parse(p) as { title: string }).title) } } }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async () => {} }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
process.env.VAPID_PUBLIC_KEY = 'x'; process.env.VAPID_PRIVATE_KEY = 'y'

const { weigh, mayBuzz, heldSince, heldText, markTold, DEFAULT_A_DAY } = await import('./allowance')
const { notifyOwner } = await import('./notifyOwner')
const { createDecision } = await import('@/lib/decisions/createDecision')
const { nextCutoff, orderClosed } = await import('@/lib/suppliers/cutoff')

const NOON = new Date('2027-01-05T01:00:00Z') // Tuesday, midday in Melbourne
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(5) }
const raise = async (title: string, x: object = {}) => { const id = await createDecision({ business_id: 'a', domain: 'growth', kind: 'idea', title, ...x }); await settle(); return id }
beforeEach(() => {
  vi.useFakeTimers({ now: NOON, toFake: ['Date', 'setTimeout'] }); h.buzz = []
  h.db = schemaDb({
    businesses: [{ id: 'a', user_id: 'o', timezone: 'Australia/Melbourne', slug: 'a' }], push_subscriptions: [{ business_id: 'a', endpoint: 'e', keys: { p256dh: '1', auth: '2' }, disabled: false }],
    agent_settings: [], owner_notifications: [], aria_autopilot_actions: [],
    pos_suppliers: [{ id: 's1', business_id: 'a', name: 'Milk Co', order_cutoff_days: [2, 4] }, { id: 's2', business_id: 'a', name: 'No Days', order_cutoff_days: null }],
  } as never)
  // The table stamps sent_at itself.
  const from = h.db.from
  h.db.from = ((t: string) => { const q = from(t); if (t === 'owner_notifications') { const ins = q.insert; q.insert = (p: object) => ins({ sent_at: new Date().toISOString(), ...p }) } return q }) as never
})

describe('the daily number', () => {
  it('small things stop first, then ordinary ones, and the last is kept for what is urgent', () => {
    const n = (w: Parameters<typeof mayBuzz>[2]) => Array.from({ length: 10 }, (_, i) => i).filter(u => mayBuzz(u, 6, w)).length
    expect([n('low'), n('normal'), n('high'), n('always')]).toEqual([4, 5, 6, 10])
    expect(mayBuzz(0, 0, 'high')).toBe(false); expect(mayBuzz(99, 0, 'always')).toBe(true)
  })
  it('a busy day: the rest wait, every one is still in Decisions, and the brief lists them most important first', async () => {
    for (let i = 0; i < 9; i++) await raise('Small ' + i, { priority: 'routine' })
    expect(h.buzz).toHaveLength(4)
    await raise('Beans close today', { priority: 'urgent' }); expect(h.buzz.at(-1)).toBe('Beans close today')
    await raise('Ordinary'); await raise('Another urgent', { priority: 'urgent' }); await raise('Third urgent', { priority: 'urgent' })
    expect(h.buzz).toHaveLength(DEFAULT_A_DAY)
    expect(h.db.tables.aria_autopilot_actions.filter(r => r.status === 'pending')).toHaveLength(13)
    const held = await heldSince('a', NOON)
    expect(held[0].title).toBe('Third urgent'); expect(held[1].title).toBe('Ordinary'); expect(held).toHaveLength(7)
    expect(heldText(held, 2)).toBe('While your phone stayed quiet, these 7 things came up:\n- Third urgent\n- Ordinary\nAnd 5 more in Decisions.')
    await markTold(held.map(x => x.id)); expect(await heldSince('a', NOON)).toEqual([])
  })
  it('one that was answered meanwhile is not brought up', async () => {
    h.db.tables.agent_settings = [{ business_id: 'a', agent_type: 'owner_channels', config: { a_day: 0 } }]
    await raise('Gone'); h.db.tables.aria_autopilot_actions[0].status = 'approved'
    expect(h.buzz).toEqual([]); expect(await heldSince('a', NOON)).toEqual([])
  })
  it('fraud, safety and food safety always come through: over the number, set to none, and at 2 am', async () => {
    h.db.tables.agent_settings = [{ business_id: 'a', agent_type: 'owner_channels', config: { a_day: 0 } }]
    vi.setSystemTime(new Date('2027-01-04T15:00:00Z'))
    for (const kind of ['card_fraud_warning', 'supplier_bank_change', 'food_safety_signoff', 'product_recall', 'gift_card_fraud_alert']) await raise(kind, { kind })
    await raise('Ordinary'); await raise('Urgent', { priority: 'urgent' })
    expect(h.buzz).toEqual(['card_fraud_warning', 'supplier_bank_change', 'food_safety_signoff', 'product_recall', 'gift_card_fraud_alert'])
  })
  it('a title cannot talk its way past the number', () => { expect(weigh({ kind: 'idea', priority: 'routine' })).toBe('low'); expect(weigh({ kind: 'mcp_proposal', priority: 'routine' })).toBe('low') })
  it('if it cannot be counted, it goes', async () => {
    h.db.fail['agent_settings:select'] = 'down'
    expect((await notifyOwner({ business_id: 'a', subject_type: 'job', subject_id: 'j', reason: 'job_failed', title: 'T', body: 'b', url: '/' })).status).toBe('sent')
  })
})

describe('a card for an order closes with the supplier’s order day', () => {
  it('Tuesday noon, orders on Wednesday and Friday: open until Wednesday midnight, and the card says so', async () => {
    await raise('Order milk', { kind: 'purchase_order', domain: 'supply', payload: { supplier_id: 's1' } })
    const c = h.db.tables.aria_autopilot_actions[0]
    expect(c.expires_at).toBe('2027-01-06T13:00:00.000Z')
    expect(c.description).toBe('They take orders tomorrow. This card closes at the end of that day.')
  })
  it('an earlier expiry stands; a later one is brought in; a supplier with no days says nothing', async () => {
    const at = async (x: object) => { await raise('o', { kind: 'reorder', ...x }); return h.db.tables.aria_autopilot_actions.at(-1)! }
    expect((await at({ expires_at: '2027-01-05T05:00:00.000Z', payload: { supplier_name: 'Milk Co' } })).expires_at).toBe('2027-01-05T05:00:00.000Z')
    expect((await at({ expires_at: '2027-01-20T05:00:00.000Z', payload: { supplier_name: 'Milk Co' } })).expires_at).toBe('2027-01-06T13:00:00.000Z')
    const none = await at({ payload: { supplier_id: 's2' } }); expect(none.expires_at).toBeUndefined(); expect(none.description).toBeUndefined()
    expect((await at({ kind: 'idea', payload: { supplier_id: 's1' } })).expires_at).toBeUndefined()
  })
  it('today is the day, and after the last day of the week it is next week', () => {
    expect(nextCutoff([1], 'Australia/Melbourne', NOON)?.says).toContain('today')
    expect(nextCutoff([0], 'Australia/Melbourne', NOON)).toMatchObject({ date: '2027-01-11', says: expect.stringContaining('Monday 11/1') })
    expect(nextCutoff([], 'Australia/Melbourne', NOON)).toBeNull()
  })
  it('a yes after the day is refused', () => {
    const d = { decision_data: { order_by: '2027-01-04' }, expires_at: '2027-01-04T13:00:00Z' }
    expect(orderClosed(d, NOON)).toBe(true); expect(orderClosed({ ...d, expires_at: '2027-01-06T13:00:00Z' }, NOON)).toBe(false)
    expect(orderClosed({ decision_data: {}, expires_at: '2027-01-04T13:00:00Z' }, NOON)).toBe(false)
  })
})
