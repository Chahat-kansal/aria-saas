import { describe, it, expect, beforeAll } from 'vitest'
import { evaluateRefundLimit, readRefundLimitPolicy, enforceRefundLimit } from './refund-limits'
import { signManagerToken } from './manager-token'

// SCAM-FIX-1 P1 — refund limits.
// MUTATION CHECKS (run, see RUN-SCAM-FIX-1.md): (a) drop the per-refund comparison → 'over the
// per-refund limit' goes red; (b) treat unknown shift total as 0 → 'fails closed' goes red;
// (c) let enforceRefundLimit ignore the policy → the route-level 403 test goes red.

beforeAll(() => { process.env.MANAGER_TOKEN_SECRET = 'test-secret-scam-fix-1' })

type Row = Record<string, unknown>
function fakeSb(tables: Record<string, Row[]>, errors: Record<string, unknown> = {}) {
  return {
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = []
      const q: Record<string, unknown> = {}
      const result = () => errors[table]
        ? { data: null, error: errors[table] }
        : { data: (tables[table] ?? []).filter(r => filters.every(f => f(r))), error: null }
      q.select = () => q
      q.eq = (c: string, v: unknown) => { filters.push(r => r[c] === v); return q }
      q.is = (c: string, v: unknown) => { filters.push(r => (r[c] ?? null) === v); return q }
      q.gte = (c: string, v: string) => { filters.push(r => String(r[c]) >= v); return q }
      q.order = () => q
  q.range = () => q
      q.limit = () => q
      q.maybeSingle = async () => { const r = result(); return { data: r.data ? (r.data[0] ?? null) : null, error: r.error } }
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(result()).then(res)
      return q
    },
  } as never
}

describe('readRefundLimitPolicy', () => {
  it('unset, blank, negative and junk are "no limit"; 0 is a real limit', () => {
    expect(readRefundLimitPolicy(null)).toEqual({ perRefund: null, perShift: null })
    expect(readRefundLimitPolicy({ max_refund_no_approval: '', max_refund_per_shift_no_approval: -1 })).toEqual({ perRefund: null, perShift: null })
    expect(readRefundLimitPolicy({ max_refund_no_approval: 0, max_refund_per_shift_no_approval: '200' })).toEqual({ perRefund: 0, perShift: 200 })
  })
})

describe('evaluateRefundLimit', () => {
  const policy = { perRefund: 50, perShift: 200 }
  it('under both limits needs no approval', () => {
    expect(evaluateRefundLimit({ amount: 50, refundedThisShift: 100, policy }).needsApproval).toBe(false)
  })
  it('over the per-refund limit needs approval, in plain language', () => {
    const v = evaluateRefundLimit({ amount: 50.01, refundedThisShift: 0, policy })
    expect(v.needsApproval).toBe(true)
    if (v.needsApproval) {
      expect(v.kind).toBe('per_refund')
      expect(v.message).toContain('A$50.01')
      expect(v.message).toContain('A$50.00')
      expect(v.message).toMatch(/manager or the owner/)
    }
  })
  it('over the per-shift running total needs approval', () => {
    const v = evaluateRefundLimit({ amount: 40, refundedThisShift: 170, policy })
    expect(v.needsApproval && v.kind).toBe('per_shift')
    if (v.needsApproval) expect(v.message).toContain('A$210.00')
  })
  it('fails closed when the shift total is unknown and a shift limit is set', () => {
    const v = evaluateRefundLimit({ amount: 1, refundedThisShift: null, policy })
    expect(v.needsApproval && v.kind).toBe('shift_unknown')
  })
  it('no limits set → never needs approval (unchanged behaviour)', () => {
    expect(evaluateRefundLimit({ amount: 9999, refundedThisShift: null, policy: { perRefund: null, perShift: null } }).needsApproval).toBe(false)
  })
})

describe('enforceRefundLimit', () => {
  const biz = (p: Row) => ({ businesses: [{ id: 'b1', enterprise_policies: p }] })
  it('no policy → passes, no approver', async () => {
    const g = await enforceRefundLimit(fakeSb(biz({})), { businessId: 'b1', amount: 500 })
    expect(g).toEqual({ ok: true, approvedBy: null })
  })
  it('over per-refund limit → 403 requires_override with the staff message', async () => {
    const g = await enforceRefundLimit(fakeSb(biz({ max_refund_no_approval: 50 })), { businessId: 'b1', amount: 80 })
    expect(g.ok).toBe(false)
    if (!g.ok) {
      expect(g.response.status).toBe(403)
      const body = await g.response.json()
      expect(body).toMatchObject({ requires_override: true, flag: 'refund_limit', limit_kind: 'per_refund' })
      expect(body.error).toContain('A$80.00')
    }
  })
  it('per-shift total counts refunds since the open register session only', async () => {
    const tables = {
      ...biz({ max_refund_per_shift_no_approval: 100 }),
      pos_cash_sessions: [{ business_id: 'b1', opened_at: new Date(Date.now() - 3600_000).toISOString(), closed_at: null }],
      pos_sales: [
        { business_id: 'b1', status: 'refunded', total_amount: -70, created_at: new Date(Date.now() - 600_000).toISOString() },
        { business_id: 'b1', status: 'refunded', total_amount: -500, created_at: new Date(Date.now() - 5 * 3600_000).toISOString() }, // before the shift
        { business_id: 'b1', status: 'completed', total_amount: 900, created_at: new Date().toISOString() },
      ],
    }
    expect((await enforceRefundLimit(fakeSb(tables), { businessId: 'b1', amount: 30 })).ok).toBe(true)
    const over = await enforceRefundLimit(fakeSb(tables), { businessId: 'b1', amount: 31 })
    expect(over.ok).toBe(false)
  })
  it('a valid manager token from the existing PIN flow passes and is the approver', async () => {
    const g = await enforceRefundLimit(fakeSb(biz({ max_refund_no_approval: 0 })), { businessId: 'b1', amount: 80, managerToken: signManagerToken('mgr-1') })
    expect(g).toEqual({ ok: true, approvedBy: 'mgr-1' })
  })
  it('a forged token does not pass', async () => {
    const g = await enforceRefundLimit(fakeSb(biz({ max_refund_no_approval: 0 })), { businessId: 'b1', amount: 80, managerToken: 'bm90LWEtdG9rZW4' })
    expect(g.ok).toBe(false)
  })
  it('unreadable policy fails closed', async () => {
    const g = await enforceRefundLimit(fakeSb({}, { businesses: { message: 'boom' } }), { businessId: 'b1', amount: 1 })
    expect(g.ok).toBe(false)
  })
})
