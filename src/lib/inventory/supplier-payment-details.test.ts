import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { assessBankChangeContext, buildPaymentChangeCard, detectPaymentDetailChange, mask } from './supplier-payment-details'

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

// SCAM-QW5 — extra signals on the bank-change card.

describe('assessBankChangeContext — SCAM-QW5', () => {
  const state = (sigs: ReturnType<typeof assessBankChangeContext>, id: string) => sigs.find(s => s.id === id)?.state
  // Fri 18 Dec 2026 15:30 Melbourne (UTC+11); Mon 14 Dec 2026 10:00 Melbourne.
  const friPm = new Date('2026-12-18T15:30:00+11:00')
  const monAm = new Date('2026-12-14T10:00:00+11:00')

  it('nothing supplied → every signal unknown, never clear', () => {
    const s = assessBankChangeContext({})
    expect(s.map(x => x.state)).toEqual(['unknown', 'unknown', 'unknown', 'unknown'])
  })

  it('look-alike sender and reply-to mismatch are flagged; the real domain is clear', () => {
    const bad = assessBankChangeContext({
      senderEmail: 'Accounts <accounts@beansupply-co.net>', replyToEmail: 'pay@gmail.com',
      knownSupplierEmails: ['orders@beansupplyco.com.au'],
    })
    expect(state(bad, 'lookalike_sender')).toBe('flag')
    expect(state(bad, 'reply_to_mismatch')).toBe('flag')
    const good = assessBankChangeContext({
      senderEmail: 'accounts@beansupplyco.com.au', replyToEmail: 'ar@mail.beansupplyco.com.au',
      knownSupplierEmails: ['orders@beansupplyco.com.au'],
    })
    expect(state(good, 'lookalike_sender')).toBe('clear')
    expect(state(good, 'reply_to_mismatch')).toBe('clear')
  })

  it('a free-mail known address says nothing about the supplier → unknown', () => {
    expect(state(assessBankChangeContext({ senderEmail: 'x@evil.com', knownSupplierEmails: ['bob@gmail.com'] }), 'lookalike_sender')).toBe('unknown')
  })

  it('first large bill and 3x-usual are flagged; history unavailable is unknown', () => {
    expect(state(assessBankChangeContext({ amount: 4800, priorAmounts: [] }), 'off_pattern_amount')).toBe('flag')
    expect(state(assessBankChangeContext({ amount: 300, priorAmounts: [] }), 'off_pattern_amount')).toBe('clear')
    expect(state(assessBankChangeContext({ amount: 1500, priorAmounts: [400, 500, 450] }), 'off_pattern_amount')).toBe('flag')
    expect(state(assessBankChangeContext({ amount: 520, priorAmounts: [400, 500, 450] }), 'off_pattern_amount')).toBe('clear')
    expect(state(assessBankChangeContext({ amount: 1500, priorAmounts: null }), 'off_pattern_amount')).toBe('unknown')
  })

  it('timing: Friday afternoon and pre-holiday flag; ordinary day clear; past the holiday list unknown', () => {
    const tz = 'Australia/Melbourne'
    expect(state(assessBankChangeContext({ receivedAt: friPm, timezone: tz }), 'risky_timing')).toBe('flag')
    expect(state(assessBankChangeContext({ receivedAt: monAm, timezone: tz }), 'risky_timing')).toBe('clear')
    const eve = assessBankChangeContext({ receivedAt: new Date('2026-12-24T10:00:00+11:00'), timezone: tz })
    expect(eve.find(s => s.id === 'risky_timing')?.text).toContain('the day before a public holiday')
    // FIX-MONEY-1 — this asserted 2027-03-02 was 'unknown' because the VIC holiday list ended in 2026.
    // The list now reads src/lib/au-public-holidays.ts (VIC covered to 2028-12-31), so 2027-03-02 (an
    // ordinary Tuesday) is now KNOWN and clear, and "past the list" moved to 2029.
    expect(state(assessBankChangeContext({ receivedAt: new Date('2027-03-02T10:00:00+11:00'), timezone: tz }), 'risky_timing')).toBe('clear')
    expect(state(assessBankChangeContext({ receivedAt: new Date('2029-03-06T10:00:00+11:00'), timezone: tz }), 'risky_timing')).toBe('unknown')
  })

  it('the card carries flagged signals in its reason and every signal in its rows', () => {
    const bill = { billKey: 'b1', supplierId: 's1', supplierName: 'Bean Co', invoiceNumber: 'INV-9' }
    const change = detectPaymentDetailChange({ bsb: '062-000', accountNumber: '99999999' }, { bsb: '062-000', accountNumber: '12345678' })
    const extra = assessBankChangeContext({ senderEmail: 'a@beansupply-co.net', knownSupplierEmails: ['o@beansupplyco.com.au'] })
    const card = buildPaymentChangeCard(bill, change, extra)!
    expect(card.aria_reason).toContain('imitates the supplier')
    expect(card.payload.extra_signals).toHaveLength(4)
    expect(card.payload.rows.some(r => r.field === 'Sender' && r.change.startsWith('⚠'))).toBe(true)
    // Without context the card is byte-for-byte the old one.
    expect(buildPaymentChangeCard(bill, change)).toEqual(buildPaymentChangeCard(bill, change, undefined))
    expect(buildPaymentChangeCard(bill, change)!.payload.extra_signals).toBeUndefined()
  })
})
