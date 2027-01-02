import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
const { claimWrites, mayWrite, releaseWrites, writesOf } = await import('./write-claims')
const { executeApprovedDecision } = await import('@/lib/pos/agent-executor')

const NOW = new Date('2027-01-05T01:00:00Z'), ago = (n: number) => new Date(NOW.getTime() - n * 3600_000).toISOString()
const order = (ref: string, qty: number, made_at = ago(3)) => ({ ref, who: ref, made_at, writes: writesOf({ lines: [{ product_id: 'milk', product_name: 'Oat milk', qty }] }) })
beforeEach(() => { h.db = schemaDb({ agent_settings: [], pos_products: [{ id: 'latte', business_id: 'a', name: 'Latte', price: 4.5 }], agent_decisions: [], pos_purchase_orders: [], pos_purchase_order_items: [], purchase_order_drafts: [], pos_future_prices: [] }) })

describe('M11P2 two cards, one thing', () => {
  it('the second order for an item says what the first did and is not placed; pressed again, it is', async () => {
    expect(await claimWrites('a', order('draft:1', 24), null, NOW)).toEqual({ ok: true })
    const r = await claimWrites('a', order('agent:2', 30), null, NOW)
    expect(r).toMatchObject({ ok: false, first: [{ first: 'order 24', now: 'order 30', who: 'draft:1' }] })
    expect(!r.ok && r.says).toBe('You already said yes to ordering Oat milk on 5/1: order 24 (draft:1). This one says: order 30.\nNothing was done. Approve again to do this one as well.')
    expect(await claimWrites('a', order('agent:2', 30), !r.ok ? r.even : '', NOW)).toEqual({ ok: true })
  })
  it('two presses in one moment: one goes, one is asked', async () => {
    h.db.tables.agent_settings = [{ business_id: 'a', agent_type: 'write_claims', config: { claims: [] }, updated_at: ago(1) }]
    const r = await Promise.all([claimWrites('a', order('x', 1), null, NOW), claimWrites('a', order('y', 2), null, NOW)])
    expect(r.filter(x => x.ok)).toHaveLength(1)
  })
  it('a third yes in between asks again; another shop, another item and the same card do not', async () => {
    await claimWrites('a', order('1', 24), null, NOW)
    const r = await claimWrites('a', order('2', 30), null, NOW); await claimWrites('a', order('3', 6), !r.ok ? r.even : '', NOW)
    expect((await claimWrites('a', order('2', 30), !r.ok ? r.even : '', NOW)).ok).toBe(false)
    expect((await claimWrites('b', order('2', 30), null, NOW)).ok).toBe(true)
    expect((await claimWrites('a', { ...order('2', 30), writes: writesOf({ lines: [{ product_id: 'tea', qty: 1 }] }) }, null, NOW)).ok).toBe(true)
    expect((await claimWrites('a', order('3', 6), null, NOW)).ok).toBe(true)
  })
  it('a price suggested after the last change is a new suggestion; one that did not go through is not in the way', async () => {
    const p = (ref: string, made_at: string) => ({ ref, who: ref, made_at, writes: writesOf({ product_id: 'latte', product_name: 'Latte', suggested_price: 5 }) })
    await claimWrites('a', p('1', ago(9)), null, new Date(ago(2)))
    expect((await claimWrites('a', p('2', ago(1)), null, NOW)).ok).toBe(true); expect((await claimWrites('a', p('3', ago(5)), null, NOW)).ok).toBe(false)
    await releaseWrites('a', '1'); await releaseWrites('a', '2'); expect((await claimWrites('a', p('3', ago(5)), null, NOW)).ok).toBe(true)
  })
  it('a price the owner has changed by hand since: old, now and asked-for, side by side', async () => {
    const data = { product_id: 'latte', product_name: 'Latte', suggested_price: 5, current_price: 4 }, card = { ref: '1', who: '1', made_at: ago(5), writes: writesOf(data) }
    const r = await mayWrite('a', card, data, null)
    expect(!r.ok && r.says).toContain('Latte was $4.00 when this was suggested and is $4.50 now. This one says: $5.00.')
    expect(await mayWrite('a', card, data, !r.ok ? r.even : '')).toEqual({ ok: true })
  })
  it('a roster week is one thing per outlet', () => expect(writesOf({ outlet_id: 'o', week_start: '2027-01-04' })).toEqual([{ key: 'roster:o:2027-01-04', about: 'the roster for the week of 4/1', says: 'publish the roster on this card' }]))
  it('the real runner: the second order is not written and its card still waits; one card is never done twice', async () => {
    const dec = (id: string, qty: number) => ({ id, business_id: 'a', agent_type: 'reorder', status: 'pending', created_at: new Date(Date.now() - 3600_000).toISOString(), expires_at: null, decision_data: { supplier_name: 'Milk Co', total_cost: qty * 2, lines: [{ product_id: 'milk', product_name: 'Oat milk', qty, unit_cost: 2, total: qty * 2 }] } })
    h.db.tables.agent_decisions = [dec('d1', 24), dec('d2', 30)]
    const run = (id: string, even?: string) => executeApprovedDecision(id, h.db as never, even)
    expect((await run('d1')).ok).toBe(true)
    const r = await run('d2'); expect([r.ok, !!r.asks, h.db.tables.pos_purchase_orders.length, h.db.tables.agent_decisions[1].status]).toEqual([false, true, 1, 'pending'])
    expect((await run('d1')).ok).toBe(false); expect(h.db.tables.pos_purchase_orders).toHaveLength(1)
    expect((await run('d2', r.asks!.even)).ok).toBe(true); expect(h.db.tables.pos_purchase_orders).toHaveLength(2)
  })
})
