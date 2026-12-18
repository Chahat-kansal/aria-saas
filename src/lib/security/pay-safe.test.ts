import { describe, it, expect } from 'vitest'
import {
  batchFingerprint, destinationFingerprint, destinationKey, evaluateCosign, getFingerprintSecret,
  latestConfirmations, maskDestination, payrollToPaymentLines, screenPaymentLines, validateCallback,
  type DestinationConfirmation, type PaymentLine,
} from './pay-safe'

// PAY-SAFE-1 Phase 1 — the pure engine. Mutation checks recorded in docs/aria/RUN-PAY-SAFE-1.md.

const KEY = 'test-key-0123456789abcdef'
const A = { bsb: '063-123', account: '1234 5678', accountName: 'Jo Smith' }
const B = { bsb: '033-999', account: '87654321', accountName: 'Jo Smith' }
const fpA = destinationFingerprint(A, KEY)!
const fpB = destinationFingerprint(B, KEY)!
const line = (dest: typeof A, payeeId: string | null = 's1', amountCents = 50_000): PaymentLine =>
  ({ payeeKind: 'staff', payeeId, payeeName: 'Jo Smith', amountCents, destination: dest })
const conf = (fingerprint: string, confirmedAt: string, outcome: 'confirmed' | 'denied' = 'confirmed', payeeId = 's1'): DestinationConfirmation =>
  ({ payeeKind: 'staff', payeeId, fingerprint, outcome, confirmedAt })

describe('destination identity', () => {
  it('formatting and leading zeros do not change identity; name is not identity', () => {
    expect(destinationKey({ bsb: '063123', account: '0012345678' })).toBe(destinationKey(A))
    expect(destinationFingerprint({ ...A, accountName: 'J SMITH' }, KEY)).toBe(fpA)
  })
  it('different account → different fingerprint; incomplete → null', () => {
    expect(fpA).not.toBe(fpB)
    expect(destinationKey({ bsb: '063123' })).toBeNull()
    expect(destinationKey({ bsb: '0631', account: '1' })).toBeNull()
  })
  it('fingerprint is keyed: no key → null, different key → different value', () => {
    expect(destinationFingerprint(A, null)).toBeNull()
    expect(destinationFingerprint(A, 'another-key-0123456789')).not.toBe(fpA)
  })
  it('masked output never contains the full account', () => {
    const m = maskDestination(A)
    expect(m).toBe('BSB •••123 · account •••678')
    expect(m).not.toContain('12345678')
  })
  it('key from env: short or absent → null', () => {
    expect(getFingerprintSecret({})).toBeNull()
    expect(getFingerprintSecret({ PAY_SAFE_FINGERPRINT_KEY: 'short' })).toBeNull()
    expect(getFingerprintSecret({ ARIA_MASTER_ENCRYPTION_KEY: KEY })).toBe(KEY)
  })
})

describe('screenPaymentLines — the hold', () => {
  it('first payment to a payee is held as new_destination', () => {
    const r = screenPaymentLines([line(A)], [], KEY)
    expect(r.clear).toHaveLength(0)
    expect(r.held[0].reason).toBe('new_destination')
  })
  it('confirmed destination is clear', () => {
    const r = screenPaymentLines([line(A)], [conf(fpA, '2026-12-01T00:00:00Z')], KEY)
    expect(r.held).toHaveLength(0)
    expect(r.clear[0].fingerprint).toBe(fpA)
  })
  it('changed bank details are held as changed_destination', () => {
    const r = screenPaymentLines([line(B)], [conf(fpA, '2026-12-01T00:00:00Z')], KEY)
    expect(r.held[0].reason).toBe('changed_destination')
    expect(r.held[0].masked).toBe('BSB •••999 · account •••321')
  })
  it('only the LATEST confirmation counts — switching back to an older account is held', () => {
    const rows = [conf(fpA, '2026-12-01T00:00:00Z'), conf(fpB, '2026-12-10T00:00:00Z')]
    expect(screenPaymentLines([line(B)], rows, KEY).clear).toHaveLength(1)
    expect(screenPaymentLines([line(A)], rows, KEY).held[0].reason).toBe('changed_destination')
  })
  it('a call-back that DENIED the details keeps them held', () => {
    const r = screenPaymentLines([line(B)], [conf(fpA, '2026-12-01T00:00:00Z'), conf(fpB, '2026-12-10T00:00:00Z', 'denied')], KEY)
    expect(r.held[0].reason).toBe('denied_on_callback')
  })
  it('confirmations are per payee — another payee\'s confirmation does not clear this one', () => {
    const r = screenPaymentLines([line(A, 's2')], [conf(fpA, '2026-12-01T00:00:00Z', 'confirmed', 's1')], KEY)
    expect(r.held[0].reason).toBe('new_destination')
  })
  it('no key → everything with details is held (fail closed)', () => {
    const r = screenPaymentLines([line(A)], [conf(fpA, '2026-12-01T00:00:00Z')], null)
    expect(r.clear).toHaveLength(0)
    expect(r.held[0].reason).toBe('cannot_verify')
  })
  it('unidentified payee is held; no details goes to noDestination, never clear', () => {
    expect(screenPaymentLines([line(A, null)], [], KEY).held[0].reason).toBe('unknown_payee')
    const r = screenPaymentLines([line({ bsb: null as unknown as string, account: '', accountName: '' })], [], KEY)
    expect(r.noDestination).toHaveLength(1)
    expect(r.clear).toHaveLength(0)
  })
  it('latestConfirmations picks by time, not by array order', () => {
    const m = latestConfirmations([conf(fpB, '2026-12-10T00:00:00Z'), conf(fpA, '2026-12-01T00:00:00Z')])
    expect(m.get('staff:s1')!.fingerprint).toBe(fpB)
  })
})

describe('validateCallback — call-back to a number already on file', () => {
  const now = new Date('2026-12-19T10:00:00Z')
  const ok = { spokeTo: 'Jo Smith', numberDialled: '0412 345 678', calledAt: '2026-12-19T09:30:00Z', outcome: 'confirmed' as const }
  it('number on file in another format → ok', () => {
    expect(validateCallback(ok, ['+61412345678'], now)).toEqual({ ok: true, numberE164: '+61412345678', outcome: 'confirmed' })
  })
  it('a number NOT on file never releases', () => {
    expect(validateCallback({ ...ok, numberDialled: '0499 999 999' }, ['0412345678'], now)).toEqual({ ok: false, reason: 'number_not_on_file' })
  })
  it('no number on file → cannot release', () => {
    expect(validateCallback(ok, [null, ''], now)).toEqual({ ok: false, reason: 'no_number_on_file' })
  })
  it('who is required; stale and future calls are refused', () => {
    expect(validateCallback({ ...ok, spokeTo: ' ' }, ['0412345678'], now)).toEqual({ ok: false, reason: 'who_missing' })
    expect(validateCallback({ ...ok, calledAt: '2026-12-15T09:00:00Z' }, ['0412345678'], now)).toEqual({ ok: false, reason: 'call_too_old' })
    expect(validateCallback({ ...ok, calledAt: '2026-12-19T11:00:00Z' }, ['0412345678'], now)).toEqual({ ok: false, reason: 'call_in_future' })
    expect(validateCallback({ ...ok, calledAt: 'yesterday' }, ['0412345678'], now)).toEqual({ ok: false, reason: 'time_invalid' })
  })
})

describe('evaluateCosign — second approver above threshold', () => {
  const policy = { thresholdCents: 500_000, approverUserIds: ['owner', 'mum'] }
  const fp = 'batch-1'
  it('not configured / at-or-under threshold → no co-sign', () => {
    expect(evaluateCosign({ amountCents: 9e9, policy: { thresholdCents: null, approverUserIds: [] }, initiatorUserId: 'owner', batchFingerprint: fp, approvals: [] }).status).toBe('not_configured')
    expect(evaluateCosign({ amountCents: 500_000, policy, initiatorUserId: 'owner', batchFingerprint: fp, approvals: [] }).status).toBe('not_required')
  })
  it('above threshold needs a second, different approver', () => {
    expect(evaluateCosign({ amountCents: 500_001, policy, initiatorUserId: 'owner', batchFingerprint: fp, approvals: [] }).status).toBe('needs_second')
    expect(evaluateCosign({ amountCents: 600_000, policy, initiatorUserId: 'owner', batchFingerprint: fp, approvals: [{ userId: 'mum', batchFingerprint: fp }] }))
      .toEqual({ status: 'satisfied', cosignerUserId: 'mum' })
  })
  it('the same person approving twice is one approval', () => {
    const approvals = [{ userId: 'owner', batchFingerprint: fp }, { userId: 'owner', batchFingerprint: fp }]
    expect(evaluateCosign({ amountCents: 600_000, policy, initiatorUserId: 'owner', batchFingerprint: fp, approvals }).status).toBe('needs_second')
  })
  it('an approver who is not designated does not count', () => {
    expect(evaluateCosign({ amountCents: 600_000, policy, initiatorUserId: 'owner', batchFingerprint: fp, approvals: [{ userId: 'stranger', batchFingerprint: fp }] }).status).toBe('needs_second')
  })
  it('approval of a different batch does not count', () => {
    expect(evaluateCosign({ amountCents: 600_000, policy, initiatorUserId: 'owner', batchFingerprint: fp, approvals: [{ userId: 'mum', batchFingerprint: 'batch-2' }] }).status).toBe('needs_second')
  })
  it('initiator is the only approver → no_eligible_approver (stays held)', () => {
    expect(evaluateCosign({ amountCents: 600_000, policy: { thresholdCents: 1, approverUserIds: ['owner'] }, initiatorUserId: 'owner', batchFingerprint: fp, approvals: [] }).status).toBe('no_eligible_approver')
  })
})

describe('batchFingerprint + payroll adapter', () => {
  it('changing any amount or destination changes the batch fingerprint; order does not', () => {
    const l1 = { payeeKind: 'staff' as const, payeeId: 's1', fingerprint: fpA, amountCents: 100 }
    const l2 = { payeeKind: 'staff' as const, payeeId: 's2', fingerprint: fpB, amountCents: 200 }
    const base = batchFingerprint([l1, l2], 'run-1')
    expect(batchFingerprint([l2, l1], 'run-1')).toBe(base)
    expect(batchFingerprint([l1, { ...l2, amountCents: 201 }], 'run-1')).not.toBe(base)
    expect(batchFingerprint([l1, { ...l2, fingerprint: fpA }], 'run-1')).not.toBe(base)
    expect(batchFingerprint([l1, l2], 'run-2')).not.toBe(base)
  })
  it('payroll lines map to staff payments; zero net pay is not a payment', () => {
    const p = payrollToPaymentLines([
      { staff_member_id: 's1', staff_name: 'Jo', net_pay_cents: 1000, bank_bsb: '063123', bank_account: '12345678', bank_account_name: 'Jo' },
      { staff_member_id: 's2', staff_name: 'Al', net_pay_cents: 0, bank_bsb: '063123', bank_account: '1', bank_account_name: null },
    ])
    expect(p).toEqual([{ payeeKind: 'staff', payeeId: 's1', payeeName: 'Jo', amountCents: 1000, destination: { bsb: '063123', account: '12345678', accountName: 'Jo' } }])
  })
})
