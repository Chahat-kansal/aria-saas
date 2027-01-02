import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Call, Result } from '@/lib/aria/test-fakes/recording-supabase'

/** MS-NOTICE (M53). Breaks that must turn this red are listed in docs/aria/RUN-MS-NOTICE.md. */
const h = vi.hoisted(() => ({ tables: {} as Record<string, unknown>, fail: new Set<string>() }))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase((c: Call): Result => {
    if (h.fail.has(c.table)) return { data: null, error: { message: 'gone' } }
    const one = c.ops.some(o => o.name === 'maybeSingle'), d = h.tables[c.table]
    return { data: one ? (Array.isArray(d) ? d[0] ?? null : d ?? null) : d ?? [], error: null }
  })
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
import { readHistory, settle } from './read'
import { both, forViewer, mayOpen, OWNER, viewerFrom } from './access'
import { changeLines, notCampaign, oncePerMove, purchaseLines, saleLine, soldByDay, suggestionLine, whoFrom, type Line } from './words'

const ID = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', BOSS = '33333333-3333-4333-8333-333333333333', NOW = Date.parse('2026-12-20T03:00:00Z')
const who = whoFrom(new Map([[BOSS, 'You'], [OTHER, 'Mia Chen']]))
const undo = (rows: unknown[]) => ({ undo: [{ table: 'pos_products', rows }] })
const log = (o: Record<string, unknown> = {}) => ({ id: 'log1', action_type: 'bulk_edit', entity_ids: [ID, OTHER], executed_at: '2026-12-20T02:30:00Z', triggered_by: 'owner_screen', user_id: BOSS, rolled_back_at: null, after_state: { changes: [] },
  before_state: undo([{ key: ID, name: 'Flat White', was: { price: 4, cost_price: 1 }, now: { price: 5, cost_price: 1.5 } }, { key: OTHER, name: 'Secret Tea', was: { price: 1 }, now: { price: 2 } }]), ...o })

describe('a saved change, told for one record', () => {
  it('says only what happened to this record, and keeps the cost in its own line', () => {
    const l = changeLines(log(), ID, who, NOW)
    expect(l.map(x => [x.kind, x.what, x.who, x.needs])).toEqual([['price', 'Price A$4.00 → A$5.00', 'You', undefined], ['cost', 'Cost price A$1.00 → A$1.50', 'You', ['cost']]].map(a => a))
    expect(JSON.stringify(l)).not.toContain('Secret Tea')
  })
  it('offers Undo only for an hour, only where it was written down, and says when it puts back more than this one', () => {
    expect(changeLines(log(), ID, who, NOW)[0]).toMatchObject({ undo_id: 'log1', undo_says: 'Undo (puts back all 2 items)' })
    expect(changeLines(log(), ID, who, NOW + 3600_000)[0].undo_id).toBeUndefined()
    expect(changeLines(log({ rolled_back_at: '2026-12-20T02:40:00Z' }), ID, who, NOW)[0]).toMatchObject({ undone: true })
    expect(changeLines(log({ rolled_back_at: '2026-12-20T02:40:00Z' }), ID, who, NOW)[0].undo_id).toBeUndefined()
    expect(changeLines(log({ action_type: 'price_changed', before_state: { price: 4 }, after_state: { changes: ['Price A$4.00 → A$5.00'] } }), ID, who, NOW)[0].undo_id).toBeUndefined()
  })
  it('a refused action is not history, and someone unknown is null, never a guess', () => {
    expect(changeLines(log({ before_state: {}, after_state: { outcome: 'refused' } }), ID, who, NOW)).toEqual([])
    expect(changeLines(log({ user_id: '99999999-9999-4999-8999-999999999999' }), ID, who, NOW)[0].who).toBeNull()
  })
})
describe('the other lines', () => {
  it('sales: a day at a time, completed only, never practice', () => {
    const sale = (o = {}) => ({ status: 'completed', is_training: false, created_at: '2026-12-19T01:00:00Z', ...o })
    const l = soldByDay([{ sale_id: 'a', quantity: 2, line_total: 10 }, { sale_id: 'a', quantity: 1, line_total: 5 }, { sale_id: 'b', quantity: 9, line_total: 90 }, { sale_id: 'c', quantity: 9, line_total: 90 }], new Map([['a', sale()], ['b', sale({ status: 'draft' })], ['c', sale({ is_training: true })]]), d => d.slice(0, 10))
    expect(l.map(x => x.what)).toEqual(['Sold 3 in 1 sale, A$15.00'])
  })
  it('a sale or a bill with no name on it just has no name', () => expect(saleLine({ id: 's', created_at: '2026-12-19T01:00:00Z', status: 'completed', total_amount: 5 })).not.toHaveProperty('who'))
  it('the same stock movement in two tables is told once, by the one that names a person', () => {
    const a: Line = { id: '1', at: '2026-12-19T01:00:00Z', kind: 'stock', what: 'Stock +5: delivery received', who: 'Mia Chen' }
    expect(oncePerMove([a], [{ ...a, id: '2', at: '2026-12-19T01:00:03Z', who: null }, { ...a, id: '3', at: '2026-12-19T02:00:00Z' }]).map(l => l.id)).toEqual(['1', '3'])
  })
  it('a campaign text is not told twice', () => { const a: Line = { id: '1', at: '2026-12-19T01:00:00Z', kind: 'message', what: 'x' }; expect(notCampaign([{ ...a, id: '2' }], [a])).toEqual([]) })
  it('an order Aria wrote says so; its price needs permission', () => {
    const l = purchaseLines({ id: 'o', order_number: 'PO-1', created_by: 'Aria Agent', source: 'agent', created_at: '2026-12-01T00:00:00Z', received_at: '2026-12-03T00:00:00Z', received_by: null }, who, { quantity_cases: 2, confirmed_price: 48 })
    expect(l.map(x => [x.what, x.who, x.needs])).toEqual([['Order PO-1 written for 2 cases', 'Aria', undefined], ['Order PO-1 received', null, undefined], ['Order PO-1: A$48.00 a case', 'Aria', ['cost']]])
  })
  it('a suggestion: why, the answer and by whom, and how it went; an unmeasured yes says so', () => {
    const row = { id: 's', created_at: '2026-12-01T00:00:00Z', agent_type: 'pricing', decision_data: { title: 'Raise Flat White to A$5.00' }, reasoning: 'Coles is dearer', status: 'approved', reviewed_by: BOSS }
    expect(suggestionLine(row, who)).toMatchObject({ what: 'Aria suggested: Raise Flat White to A$5.00. Yes', who: 'You', why: 'Coles is dearer', turned_out: 'How it turned out is not recorded.', needs: ['cost'] })
    expect(suggestionLine(row, who, { outcome_verdict: 'worked', outcome_7d_cents: 1250 }).turned_out).toBe('It worked. A$12.50 measured after')
    expect(suggestionLine({ ...row, status: 'rejected', outcome: { reason: 'Too dear' } }, who).turned_out).toBe('Reason given: Too dear')
  })
})
describe('who may see what', () => {
  const line = (needs?: Line['needs']): Line => ({ id: 'x', at: 'x', kind: 'change', what: 'x', undo_id: 'u', undo_says: 'Undo', needs })
  it('a manager without cost sees no cost line and no Undo', () => {
    const v = viewerFrom({ can_view_reports: true })
    expect(forViewer([line(['cost']), line(['sales']), line()], v)).toEqual([{ id: 'x', at: 'x', kind: 'change', what: 'x' }, { id: 'x', at: 'x', kind: 'change', what: 'x' }])
    expect(forViewer([line(['cost'])], OWNER)[0]).toMatchObject({ undo_id: 'u' })
    expect(mayOpen(v, 'customer')).toBe(false); expect(mayOpen(viewerFrom({}), 'sale')).toBe(false)
  })
  it('somebody signed in on the till can only take away from the login', () => { expect(both(OWNER, viewerFrom({}))).toEqual(viewerFrom({})); expect(both(viewerFrom({ can_view_reports: true }), OWNER).cost).toBe(false) })
})
describe('the reader', () => {
  beforeEach(() => { fake.calls.length = 0; h.fail.clear(); h.tables = { pos_products: [{ id: ID, name: 'Flat White', created_at: '2026-01-05T00:00:00Z' }], businesses: [{ user_id: BOSS, timezone: 'Australia/Melbourne' }], aria_action_log: [log(), log({ id: 'log2', entity_ids: [OTHER] })] } })
  const go = (viewer = OWNER) => readHistory({ businessId: 'biz', type: 'product', id: ID, viewer, userId: BOSS, now: NOW })
  it('every read is this business only, and nothing is written', async () => {
    await go()
    for (const c of fake.calls) { expect(c.ops.some(o => o.name === 'eq' && ['business_id', 'id'].includes(String(o.args[0])) && o.args[1] === 'biz'), c.table).toBe(true); expect(c.ops.some(o => ['insert', 'update', 'delete', 'upsert'].includes(o.name))).toBe(false) }
  })
  it('newest first, back to the day it was added, and never another record’s change', async () => {
    const r = await go(); if (!r || r === 'not_allowed') throw new Error('no history')
    expect(r.lines.map(l => l.id)).toEqual(['log1', 'log1:cost', 'made']); expect(r.since).toBe('2026-01-05T00:00:00Z'); expect(r.short).toEqual([])
  })
  it('a record of another business is not found; a list that fails is named', async () => {
    h.fail.add('pos_waste_log'); expect(await go()).toMatchObject({ unread: ['waste'] })
    h.tables.pos_products = []; expect(await go()).toBeNull()
  })
  it('a list longer than is read says how far back it goes', async () => {
    h.tables.pos_waste_log = Array.from({ length: 121 }, (_, i) => ({ id: 'w' + i, quantity: 1, reason: 'expired', recorded_at: new Date(NOW - i * 86400_000).toISOString() }))
    expect(await go()).toMatchObject({ short: [{ what: 'waste', back_to: new Date(NOW - 119 * 86400_000).toISOString() }] })
  })
  it('a line with no date is left out', () => expect(settle([{ id: 'a', at: 'undefined', kind: 'change', what: 'x' }], [], []).lines).toEqual([]))
})
