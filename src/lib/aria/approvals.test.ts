import { describe, expect, it } from 'vitest'
import { mergeApprovals } from './approvals'
import { approvalRequest } from './approvals-shared'

const d = (id: string, title: string, day: number, x: object = {}) => ({ id, title, description: '', amount_cents: null, requires_stepup: false, priority: 'routine', kind: null, created_at: '2026-12-' + day + 'T00:00:00Z', ...x })
describe('GAPS-1 (K11) — one approvals list', () => {
  it('holds both queues, folds repeats newest first, and puts urgent ones on top', () => {
    const a = mergeApprovals([d('1', 'Reorder milk', 20), d('2', 'Reorder Milk', 22), d('3', 'Fridge temp', 10, { priority: 'urgent' })], [{ id: '9', title: 'Raise latte price', status: 'pending', created_at: '2026-12-23T00:00:00Z' }], 4)
    expect(a.items.map(i => i.title)).toEqual(['Fridge temp', 'Raise latte price', 'Reorder Milk'])
    expect(a.items[2].ids).toEqual(['2', '1']); expect(a).toMatchObject({ total: 3, older: 4 })
  })
  it('two bills with one title and different amounts are two approvals; a missing amount is not $0', () => {
    const a = mergeApprovals([d('1', 'Pay Riverina', 20, { amount_cents: 10000 }), d('2', 'Pay Riverina', 21, { amount_cents: 25050 }), d('3', 'Other', 21)], [], 0)
    expect(a).toMatchObject({ total: 3, amount_cents: 35050, without_amount: 1 })
  })
  it('says what a yes does: only a connected-app request is carried out', () => {
    const [c, n] = [mergeApprovals([d('1', 'Send', 20, { kind: 'connector_write' })], [], 0), mergeApprovals([d('1', 'Send', 20)], [], 0)]
    expect(c.items[0].on_yes).toMatch(/Aria does this/); expect(n.items[0].on_yes).toMatch(/do it yourself/)
  })
  it('acts only through the route that already owns each queue', () => {
    expect(approvalRequest({ queue: 'decision' }, 'x', 'b', true, 'tok')).toEqual({ url: '/api/owner/decisions', method: 'POST', body: { business_id: 'b', id: 'x', action: 'approve', stepup_token: 'tok' } })
    expect(approvalRequest({ queue: 'idea' }, 'x', 'b', false)).toEqual({ url: '/api/aria/actions/x', method: 'PATCH', body: { status: 'ignored' } })
  })
})

// M54 — a total for each kind, out of the same rows as the one total.
describe('by kind', () => {
  const row = (id: string, title: string, o: Record<string, unknown> = {}) => ({ id, title, created_at: `2026-12-${id.padStart(2, '0')}T00:00:00Z`, priority: null, kind: 'money', domain: 'money', amount_cents: null, requires_stepup: false, ...o })
  it('the kinds add up to the total, and what gives no amount is named, not counted as $0', () => {
    const a = mergeApprovals([
      row('10', 'Order milk', { kind: 'purchase_order', domain: 'supply', amount_cents: 84000 }), row('11', 'Order beans', { kind: 'purchase_order', domain: 'supply' }), row('12', 'Order cups', { kind: 'purchase_order', domain: 'supply', amount_cents: 1050 }),
      row('13', 'Refund still owed', { kind: 'refund_owed', amount_cents: 2550 }), row('14', 'A guess', { kind: 'hypothesis', amount_cents: 999 }), row('15', 'Odd one', { kind: 'never_seen', domain: null }),
    ], [{ id: '9', title: 'Raise lattes', created_at: '2026-12-09T00:00:00Z', status: 'pending' }], 0)
    expect(a.groups).toEqual([
      { sort: 'Stock orders', count: 3, amount_cents: 85050, unpriced: ['Order beans'] }, { sort: 'Refunds to send back', count: 1, amount_cents: 2550, unpriced: [] },
      { sort: 'Ideas', count: 2, amount_cents: 0, unpriced: ['A guess', 'Raise lattes'] }, { sort: 'Other', count: 1, amount_cents: 0, unpriced: ['Odd one'] },
    ])
    expect([a.groups.reduce((n, g) => n + g.amount_cents, 0), a.groups.reduce((n, g) => n + g.count, 0), a.groups.reduce((n, g) => n + g.unpriced.length, 0)]).toEqual([a.amount_cents, a.total, a.without_amount])
  })
})
