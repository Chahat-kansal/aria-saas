import { describe, expect, it, vi } from 'vitest'
import { makeTestDb, type TestDb } from '@/lib/aria/proactive/test-db'

const h = vi.hoisted(() => ({ db: null as unknown as TestDb, asked: [] as string[], fail: '' }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  // The rows a table holds, through only the filters that name the shop and the row; ilike and order pass through.
  const eqs: Array<[string, unknown]> = []
  const q: Record<string, unknown> = {}
  const run = () => h.fail === t ? { data: null, error: { message: 'down' } } : { data: (h.db.tables[t] ?? []).filter(r => eqs.every(([c, v]) => r[c] === v)), error: null }
  for (const m of ['select', 'ilike', 'order', 'limit']) q[m] = () => q
  q.eq = (c: string, v: unknown) => { eqs.push([c, v]); h.asked.push(`${t}.${c}`); return q }
  q.maybeSingle = async () => { const r = run(); return r.error ? r : { data: r.data![0] ?? null, error: null } }
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok)
  return q
} } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/licence/age-store', () => ({ handOvers: async () => ({ by: new Map(), error: null }) }))
vi.mock('./shop-stripe', () => ({ loadShop: async () => ({ refunds: { pi_1: { state: 'done', cents: 500, take: 0, n: 1, at: '2026-12-22T01:00:00Z' } } }) }))
vi.mock('./card-alerts', () => ({ DISPUTE_KIND: 'card_dispute' }))
import { loadPack } from './dispute-pack'

const CARD = '11111111-1111-4111-8111-111111111111'
const seed = (order: Record<string, unknown> = {}) => { h.fail = ''; h.asked.length = 0; h.db = makeTestDb({
  aria_autopilot_actions: [{ id: CARD, business_id: 'b1', kind: 'card_dispute', title: 'Card payment disputed: $25.50 for order ONL-1', description: 'Answer by Monday.', action_data: { payment: 'pi_1', dispute: 'dp_1', about: 'order ONL-1', about_id: 'o1' } }],
  businesses: [{ id: 'b1', name: 'Sip', abn: '12 345 678 901' }],
  pos_online_orders: [{ id: 'o1', business_id: 'b1', order_number: 'ONL-1', customer_name: 'Sam Lee', customer_phone: '0400111222', customer_email: 'sam@x.test', fulfillment_type: 'pickup', delivery_address: '9 Hidden St', total: 25.5, items: [{ product_name: 'Pie', quantity: 3, unit_price: 8.5 }], created_at: '2026-12-21T01:00:00Z', paid_at: '2026-12-21T01:01:00Z', accepted_at: null, ready_at: '2026-12-21T01:20:00Z', picked_up_at: null, sale_id: 's1', ...order }],
  pos_sales: [{ id: 's1', business_id: 'b1', sale_number: 'S-9', created_at: '2026-12-21T01:01:00Z', tax_amount: 2.32, total_amount: 25.5, card_last4: '4242' }],
  sms_send_log: [{ business_id: 'b1', body: 'Hi Sam, your order ONL-1 is ready', created_at: '2026-12-21T01:20:00Z', status: 'sent' }, { business_id: 'b1', body: 'Order ONL-10 is ready', created_at: '2026-12-21T02:00:00Z', status: 'sent' }, { business_id: 'b2', body: 'ONL-1 elsewhere', created_at: '2026-12-21T02:00:00Z', status: 'sent' }],
  deliveries: [], email_send_log: [],
}) }

describe('M99 — the evidence for a card dispute', () => {
  it('puts the record together, and says what there is no record of', async () => {
    seed(); const p = (await loadPack('b1', CARD, new Date('2027-01-02T00:00:00Z')))!, all = JSON.stringify(p)
    expect(p.parts.map(x => x.title)).toEqual(['The order', 'When', 'The receipt', 'Messages from the shop about it', 'Refunds'])
    expect(p.parts[0].lines).toEqual([{ name: 'Pie', qty: 3, amount: '$25.50' }])
    expect(p.parts[3].messages!.map(m => m.text)).toEqual(['Hi Sam, your order ONL-1 is ready']) // not ONL-10, not another shop
    expect(p.parts[4].rows[0].value).toMatch(/^\$5\.00, /)
    expect(p.missing).toEqual(['When: accepted', 'When: picked up'])
    expect(p.parts[1].rows.find(r => r.label === 'Picked up')!.value).toBeNull()
    for (const secret of ['0400111222', 'sam@x.test', '9 Hidden St', '4242', 'pi_1', 'dp_1']) expect(all).not.toContain(secret)
  })
  it('a delivery shows where it went, and that no tracking is on record', async () => {
    seed({ fulfillment_type: 'delivery' }); const p = (await loadPack('b1', CARD))!
    expect(p.parts[0].rows.find(r => r.label === 'Delivered to')!.value).toBe('9 Hidden St')
    expect(p.missing).toContain('Proof they got it: tracking number')
  })
  it('another shop gets nothing, and a read that failed is never shown as a gap', async () => {
    seed(); expect(await loadPack('b2', CARD)).toBeNull(); expect(await loadPack('b1', "x' or 1")).toBeNull()
    h.fail = 'sms_send_log'; await expect(loadPack('b1', CARD)).rejects.toThrow('texts not read')
    seed(); await loadPack('b1', CARD)
    for (const t of ['aria_autopilot_actions', 'pos_online_orders', 'pos_sales', 'deliveries', 'sms_send_log', 'email_send_log']) expect(h.asked).toContain(t + '.business_id')
  })
})
