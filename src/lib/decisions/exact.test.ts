import { describe, it, expect } from 'vitest'
import { actionPrint, canonical, changesBetween, confirmWith, decisionPrint, planPrint, readPrint, splitConfirm, stepPrint } from './exact'
import { actionDecisionRequest, proposalFrom, type ProposedAction } from '@/lib/aria/action-approval'
import { approvalRequest } from '@/lib/aria/approvals-shared'
import { isConfirmation } from '@/lib/aria/ask/action-planner'

const planned: ProposedAction = { type: 'create_promotion', title: 'Ten off coffee', description: '', preview: [], affected_count: 3, payload: { discount_amount: 10, category: 'Coffee', days: [1, 2] } }

describe('S5-2 what runs is what was shown', () => {
  it('is the same print whatever order the database gives the keys back in, and different for any change', () => {
    expect(canonical({ b: 1, a: { d: null, c: [1] } })).toBe(canonical({ a: { c: [1] }, b: 1 }))
    const back = JSON.parse('{"payload":{"days":[1,2],"category":"Coffee","discount_amount":10},"title":"Ten off coffee","type":"create_promotion"}')
    expect(actionPrint(back)).toBe(actionPrint(planned))
    for (const payload of [{ ...planned.payload, discount_amount: 11 }, { ...planned.payload, days: [2, 1] }, { ...planned.payload, extra: 'x' }]) expect(actionPrint({ ...planned, payload })).not.toBe(actionPrint(planned))
  })
  it('the owner’s own second yes to a large change is not a change', () => expect(actionPrint({ ...planned, payload: { ...planned.payload, confirm_mass: true } })).toBe(actionPrint(planned)))
  it('a decision is printed on its words, its amount and what would be carried out', () => {
    const r = { title: 'Order', description: 'x', amount_cents: 100, kind: 'purchase_order', action_data: { a: 1 }, created_at: '1' }
    expect(decisionPrint({ ...r, created_at: '2', status: 'approved' })).toBe(decisionPrint(r))
    for (const d of [{ amount_cents: 101 }, { description: 'y' }, { action_data: { a: 2 } }, { title: 'Orders' }]) expect(decisionPrint({ ...r, ...d })).not.toBe(decisionPrint(r))
  })
  it('a plan step prints the same from the card and from its row', () => {
    const card = { index: 1, title: 'Set stock', capability_id: 'adjust_stock', payload: { product_id: 'p', quantity: 4 } }
    const row = { step_index: 1, title: 'Set stock', action_type: 'adjust_stock', action_data: { quantity: 4, gate: 'auto', product_id: 'p', capability: 'adjust_stock' } }
    expect(stepPrint(row)).toBe(stepPrint(card)); expect(planPrint([row])).toBe(planPrint([card]))
  })
  it('the press still reads as a yes, and the print comes off it', () => {
    const body = actionDecisionRequest('approve', 'c1', planned).body, m = String(body.message)
    expect(isConfirmation(m)).toBe(true)
    expect(splitConfirm(m)).toEqual({ message: 'confirm', shown: actionPrint(planned) })
    expect(splitConfirm('confirm #hello')).toEqual({ message: 'confirm #hello', shown: null })
    expect(splitConfirm(confirmWith('zz'))).toEqual({ message: confirmWith('zz'), shown: null })
    expect(readPrint('A'.repeat(32))).toBe(null)
  })
  it('the card that comes back says what was pressed', () => {
    actionDecisionRequest('approve', 'c1', planned)
    const next = { ...planned, payload: { ...planned.payload, discount_amount: 15 } }
    expect(proposalFrom({ action: 'fork', planned: next, changed: true })?.was).toEqual(planned)
    expect(proposalFrom({ action: 'fork', planned: next })?.was).toBeUndefined()
    expect(changesBetween(planned.payload, next.payload)).toEqual([{ what: 'discount amount', was: '10', now: '15' }])
  })
  it('old and new leave out codes, and say when something was not there', () => {
    expect(changesBetween({ id: 'a', note: 'x' }, { id: 'b', note: 'x', qty: 2 })).toEqual([{ what: 'qty', was: 'not set', now: '2' }])
  })
  it('the approvals list sends the print with a yes, and not with a no', () => {
    const a = { queue: 'decision' as const, prints: { d1: 'f'.repeat(32) } }
    expect(approvalRequest(a, 'd1', 'b', true).body.shown).toBe('f'.repeat(32))
    expect(approvalRequest(a, 'd1', 'b', false).body).not.toHaveProperty('shown')
  })
})
