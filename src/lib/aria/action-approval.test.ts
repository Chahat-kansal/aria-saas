import { describe, it, expect } from 'vitest'
import { proposalFrom, actionDecisionRequest, actionMoneyLines } from './action-approval'
import { isConfirmation } from '@/lib/aria/ask/action-planner'

describe('PARITY-2A P2 · approve / reject requests — the classic page\'s, unchanged', () => {
  it('⚠️ A REJECT NEVER EXECUTES: it goes to the clearing route and carries no confirmation', () => {
    const r = actionDecisionRequest('reject', 'c1')
    expect(r.url).toBe('/api/aria/ask/action')
    expect(r.body.intent).toBe('cancel')
    // the ask route executes a staged action only on a confirmation word (pending-action lane)
    expect(r.body.message === undefined || !isConfirmation(String(r.body.message))).toBe(true)
    expect(r.url).not.toBe('/api/aria/ask')
  })

  it('approve is the confirmation the pending-action lane executes on — and only that', () => {
    const r = actionDecisionRequest('approve', 'c1')
    expect(r.url).toBe('/api/aria/ask')
    expect(isConfirmation(String(r.body.message))).toBe(true)
    expect(r.body.conversation_id).toBe('c1')
  })
})

describe('PARITY-2A P2 · proposalFrom', () => {
  const planned = { type: 'create_promotion', title: 'Create 10% off', description: 'd', preview: ['x'], affected_count: 1, payload: {} }
  it('reads a staged action and its propose-only flag', () => {
    expect(proposalFrom({ action: 'fork', planned, propose_only: true })!.proposeOnly).toBe(true)
    expect(proposalFrom({ action: 'preview', planned })!.planned.title).toBe('Create 10% off')
  })
  it('an executed result or an export is not a proposal', () => {
    expect(proposalFrom({ type: 'execution_result', ok: true })).toBeNull()
    expect(proposalFrom(null)).toBeNull()
    expect(proposalFrom({ action: 'fork' })).toBeNull()
  })
})

describe('PARITY-2A P2 · actionMoneyLines — only what the payload carries', () => {
  it('shows a fixed discount and a minimum spend in dollars', () => {
    expect(actionMoneyLines({ type: 'create_promotion', payload: { promotion_type: 'fixed_discount', discount_amount: 5, min_spend: 20 } }))
      .toEqual([{ label: 'Discount', value: '$5.00' }, { label: 'Minimum spend', value: '$20.00' }])
  })
  it('a percentage stays a percentage', () => {
    expect(actionMoneyLines({ type: 'bulk_price_update', payload: { price_change_type: 'increase_pct', price_change_value: 10 } }))
      .toEqual([{ label: 'Price rise', value: '+10%' }])
  })
  it('an invoice with an unpriced line has an unknown total, never a smaller one', () => {
    expect(actionMoneyLines({ type: 'create_invoice', payload: { items: [{ quantity: 2, unit_price: 10 }, { quantity: 1 }] } })[0]!.value)
      .toMatch(/Not known/)
    expect(actionMoneyLines({ type: 'create_invoice', payload: { items: [{ quantity: 2, unit_price: 10.5 }] } })[0]!.value).toBe('$21.00')
  })
  it('no figure in the payload → no line at all (never $0.00)', () => {
    expect(actionMoneyLines({ type: 'create_promotion', payload: {} })).toEqual([])
    expect(actionMoneyLines({ type: 'adjust_stock', payload: { quantity: 3 } })).toEqual([])
  })
})
