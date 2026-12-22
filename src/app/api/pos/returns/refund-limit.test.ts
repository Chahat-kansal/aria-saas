import { describe, it, expect, vi, beforeEach } from 'vitest'
import { state, reset, jsonReq, call } from '@/app/api/pos/lr5-fake-db'

// SCAM-FIX-1 P1 — the till's main refund path (ReturnModal → POST /api/pos/returns) is gated by the
// owner's refund limit BEFORE processReturn records anything.
// MUTATION CHECK: delete `approve` in route.ts → 'over the limit' goes red.

// POS-1 — the engine now asks the gate itself, with the amount IT worked out from the sale (20 here). The
// till's own price is not used: a till sending a lower one used to slip under the limit.
type Gate = { ok: boolean; response?: Response }
const recorded = vi.fn()
const processReturn = vi.fn(async (_db: unknown, input: { refund_method: string; approve?: (n: number) => Promise<Gate> }) => {
  const gate = input.refund_method === 'exchange' ? null : await input.approve?.(20)
  if (gate && !gate.ok) return { ok: false, error: 'refund_limit', response: gate.response }
  recorded()
  return { ok: true, result: { return_number: 'RET-0001', total_refund: 20 } }
})
vi.mock('@/lib/pos/return-engine', () => ({
  processReturn: (...a: unknown[]) => (processReturn as unknown as (...x: unknown[]) => unknown)(...a),
  REASON_CODES: ['changed_mind'], REFUND_METHODS: ['original_payment', 'exchange', 'card'], CONDITIONS: ['new'],
  detectReturnAbuse: async () => ({ flag: false, reason: null }),
}))
vi.mock('@/lib/api/with-error-capture', async () => {
  const f = await import('@/app/api/pos/lr5-fake-db')
  return {
    withErrorCapture: (_n: string, h: unknown) => h,
    withBusinessContext: (_n: string, h: (req: Request, ctx: unknown, b: unknown) => unknown) =>
      (req: Request, ctx: unknown) => h(req, ctx, { supabase: f.fakeDb(), userId: 'u1', businessId: 'biz-1' }),
  }
})

import { POST } from './route'

const body = (refund_method: string) => ({
  original_sale_id: 's1', reason_code: 'changed_mind', refund_method,
  lines: [{ original_item_id: 'i1', product_id: 'p1', product_name: 'Gin', quantity: 2, unit_price: 0.01, condition: 'new', restock: true }],
})

beforeEach(() => {
  reset(); processReturn.mockClear(); recorded.mockClear()
  state.tables.businesses = [{ id: 'biz-1', enterprise_policies: { max_refund_no_approval: 15 } }]
})

describe('POST /api/pos/returns — refund limit', () => {
  it('over the limit → 403 with the plain-language reason; nothing recorded', async () => {
    const res = await call(POST, jsonReq('http://aria.test/api/pos/returns', 'POST', body('original_payment')))
    expect(res.status).toBe(403)
    const d = await res.json()
    expect(d).toMatchObject({ requires_override: true, flag: 'refund_limit' })
    expect(d.error).toContain('A$20.00')
    expect(recorded).not.toHaveBeenCalled()
  })
  it('under the limit → processed', async () => {
    state.tables.businesses = [{ id: 'biz-1', enterprise_policies: { max_refund_no_approval: 25 } }]
    const res = await call(POST, jsonReq('http://aria.test/api/pos/returns', 'POST', body('original_payment')))
    expect(res.status).toBe(201)
    expect(recorded).toHaveBeenCalledTimes(1)
  })
  it('an exchange moves no money out and is not limited', async () => {
    const res = await call(POST, jsonReq('http://aria.test/api/pos/returns', 'POST', body('exchange')))
    expect(res.status).toBe(201)
  })
})
