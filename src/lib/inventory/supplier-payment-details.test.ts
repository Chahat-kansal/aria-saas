import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { buildPaymentChangeCard, detectPaymentDetailChange, mask } from './supplier-payment-details'

const created: Array<Record<string, unknown>> = []
vi.mock('@/lib/decisions/createDecision', () => ({
  createDecision: vi.fn(async (p: Record<string, unknown>) => { created.push(p); return 'dec-9' }),
}))

// MB2 P4 — changed BSB → urgent card. Mutation: compare the bill against ITSELF (same row) instead
// of against last-seen → the changed-BSB tests go red.

const lastSeen = { bsb: '063-123', accountNumber: '1234 5678', accountName: 'Bidfood Pty Ltd' }
const bill = { billKey: 'bidfood:INV-900', supplierId: 's1', supplierName: 'Bidfood', invoiceNumber: 'INV-900' }

describe('detectPaymentDetailChange — MB2 P4', () => {
  it('changed BSB is detected; formatting differences are not', () => {
    const c = detectPaymentDetailChange({ bsb: '033 999', accountNumber: '12345678', accountName: 'BIDFOOD  pty ltd' }, lastSeen)
    expect(c.status).toBe('changed')
    expect(c.changed).toEqual(['bsb'])
    expect(c.diff).toEqual([{ field: 'bsb', before: '•••123', after: '•••999' }])
  })

  it('same details, different formatting → unchanged', () => {
    expect(detectPaymentDetailChange({ bsb: '063123', accountNumber: '1234-5678' }, lastSeen).status).toBe('unchanged')
  })

  it('no baseline → no_baseline, never "unchanged"', () => {
    expect(detectPaymentDetailChange({ bsb: '063123' }, null).status).toBe('no_baseline')
  })

  it('no details on the bill → not_on_bill', () => {
    expect(detectPaymentDetailChange({}, lastSeen).status).toBe('not_on_bill')
  })

  it('a field missing on one side is not a change', () => {
    expect(detectPaymentDetailChange({ accountNumber: '12345678' }, lastSeen).status).toBe('unchanged')
  })

  it('PRIVACY: masks to the last 3 digits', () => {
    expect(mask('accountNumber', '1234 5678')).toBe('•••678')
  })
})

describe('buildPaymentChangeCard — MB2 P4', () => {
  it('urgent card, masked values only, says nothing was held', () => {
    const card = buildPaymentChangeCard(bill, detectPaymentDetailChange({ bsb: '033999', accountNumber: '87654321' }, lastSeen))!
    expect(card.priority).toBe('urgent')
    expect(card.title).toBe("Bidfood's bank details changed on bill INV-900")
    expect(card.subtitle).toMatch(/has not changed or held any payment/)
    const json = JSON.stringify(card)
    expect(json).not.toContain('87654321')
    expect(json).not.toContain('12345678')
    expect(json).not.toContain('033999')
    expect(card.payload.rows).toEqual([
      { field: 'BSB', change: '•••123 → •••999' },
      { field: 'account number', change: '•••678 → •••321' },
    ])
  })

  it('nothing changed → no card', () => {
    expect(buildPaymentChangeCard(bill, detectPaymentDetailChange(lastSeen, lastSeen))).toBeNull()
  })
})

describe('reviewSupplierPaymentDetails — MB2 P4 runner', () => {
  beforeEach(() => { created.length = 0 })
  const sb = {
    from() {
      const q = { select() { return q }, eq() { return q }, limit() { return q },
        then(res: (v: unknown) => unknown) { return Promise.resolve({ data: [], error: null }).then(res) } }
      return q
    },
  } as unknown as SupabaseClient

  it('changed BSB → one urgent money-domain decision; payment flow untouched', async () => {
    const { reviewSupplierPaymentDetails } = await import('./invoice-dock-review')
    const r = await reviewSupplierPaymentDetails(sb, 'b', bill, { bsb: '033999' }, lastSeen)
    expect(r).toMatchObject({ proposed: true, decisionId: 'dec-9', status: 'changed' })
    expect(created[0]).toMatchObject({ domain: 'money', kind: 'supplier_payment_details_changed', priority: 'urgent' })
    expect(created[0].amount_cents).toBeUndefined()
    expect(created[0].requires_stepup).toBeUndefined()
  })

  it('no baseline → nothing proposed', async () => {
    const { reviewSupplierPaymentDetails } = await import('./invoice-dock-review')
    const r = await reviewSupplierPaymentDetails(sb, 'b', bill, { bsb: '033999' }, null)
    expect(r.proposed).toBe(false)
    expect(created).toHaveLength(0)
  })
})
