import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-SAFETY-1 PHASE 2 — a mid-sale price override must never wait on the AI observation.
// ariaObserve awaits a model call; here it NEVER resolves, so a route that awaited it would hang.

const calls: { waitUntil: Promise<unknown>[]; observed: number } = { waitUntil: [], observed: 0 }

vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { calls.waitUntil.push(p) } }))
vi.mock('@/lib/aria/brain', () => ({
  ariaObserve: () => { calls.observed++; return new Promise(() => { /* a model call that never returns */ }) },
}))
const audit: Array<Record<string, unknown>> = []
vi.mock('@/lib/pos/check-permission', () => ({ writeAuditLog: async (_sb: unknown, e: Record<string, unknown>) => { audit.push(e); return true } }))

function chain(result: unknown): unknown {
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'insert']) self[m] = () => self
  self.maybeSingle = () => Promise.resolve(result)
  self.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res)
  return self
}
const ctx = {
  userId: 'user-1',
  businessId: 'biz-1',
  supabase: { from: () => chain({ data: { id: 'pu-1', role: 'manager', permissions: { can_override_price: true } }, error: null }) },
}
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, h: unknown) => h,
  withBusinessContext: (_n: string, h: (req: Request, c: unknown, x: unknown) => Promise<Response>) => (req: Request) => h(req, undefined, ctx),
}))

beforeEach(() => { calls.waitUntil = []; calls.observed = 0 })

describe('POST /api/pos/cart-line-actions — the sale path never awaits the AI', () => {
  it('answers while the AI observation is still pending, and hands it to waitUntil', async () => {
    const { POST } = await import('./route')
    const req = new Request('http://x/api/pos/cart-line-actions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ product_id: null, product_name: 'Flat White', original_unit_price: 4.5, new_unit_price: 4, reason: 'regular' }),
    })
    const res = await Promise.race([
      (POST as unknown as (r: Request) => Promise<Response>)(req),
      new Promise<'hung'>(r => setTimeout(() => r('hung'), 1000)),
    ])
    expect(res).not.toBe('hung')
    expect((res as Response).status).toBe(200)
    expect(calls.waitUntil).toHaveLength(1)
    // The observation still runs (after the response) — only its waiting moved.
    await new Promise(r => setTimeout(r, 50))
    expect(calls.observed).toBe(1)
  })

  // FIX-SAFETY-1 PHASE 4 — the audit row goes through the canonical admin writer.
  it('records the override through writeAuditLog with the columns pos_audit_log has', async () => {
    audit.length = 0
    const { POST } = await import('./route')
    await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/pos/cart-line-actions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ product_name: 'Flat White', original_unit_price: 4.5, new_unit_price: 4, reason: 'regular' }),
    }))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ business_id: 'biz-1', action: 'price_override', performed_by: 'user-1', pos_user_id: 'pu-1', amount: 4, reason_code: 'price_override', reason_note: 'regular' })
  })
})
