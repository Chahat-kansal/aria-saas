import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 A4 — this route sends a real, paid customer SMS and had no caller authentication;
// anyone holding a sale_id could trigger it. It is now internal-only through verifyCronAuth, and
// its one caller (pos/sales) sends the shared secret while staying fire-and-forget.
//
// MUTATION CHECK: delete the `const denied = verifyCronAuth(req); if (denied) return denied` pair
// in route.ts and the first two tests go red.

const adminFrom = vi.fn()
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (...a: unknown[]) => adminFrom(...a) } }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: vi.fn(async () => ({ ok: true })) }))
vi.mock('@/lib/security/rate-limit', () => ({
  rateLimit: vi.fn(async () => ({ allowed: true })),
  tooManyRequests: vi.fn(),
  clientIp: () => '1.1.1.1',
}))

async function post(headers: Record<string, string>): Promise<Response> {
  const { POST } = await import('./route')
  return POST(new Request('http://aria.test/api/reviews/auto-request', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ sale_id: 's1', business_id: 'b1' }),
  }))
}

beforeEach(() => {
  process.env.CRON_SECRET = 'test-cron-secret'
  adminFrom.mockReset()
  adminFrom.mockImplementation(() => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { review_auto_request_enabled: false }, error: null }) }
    return q
  })
})

describe('POST /api/reviews/auto-request — internal-only', () => {
  it('an unauthenticated call is refused before any lookup', async () => {
    const res = await post({})
    expect(res.status).toBe(401)
    expect(adminFrom).not.toHaveBeenCalled()
  })

  it('a wrong bearer is refused', async () => {
    const res = await post({ authorization: 'Bearer nope' })
    expect(res.status).toBe(401)
    expect(adminFrom).not.toHaveBeenCalled()
  })

  it('the internal secret proceeds to the business settings check', async () => {
    const res = await post({ authorization: 'Bearer test-cron-secret' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ skipped: true, reason: 'auto-request disabled' })
  })

  it('a failed review_request_log insert after the SMS went out is logged, request still ok', async () => {
    // Chosen behaviour: the SMS is already sent, so the answer stays ok:true; the failure is logged.
    // MUTATION CHECK: remove the `if (logErr) console.error(...)` line and this goes red.
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    adminFrom.mockImplementation((table: string) => {
      const rows: Record<string, unknown> = {
        businesses: { id: 'b1', name: 'Sip', google_place_id: 'gp1', review_auto_request_enabled: true, review_request_min_spend_cents: 100, review_request_cooldown_days: 60 },
        pos_sales: { id: 's1', customer_id: 'c1', total_amount: 20, status: 'completed' },
        pos_customers: { id: 'c1', name: 'Ann Lee', phone: '0400000000', marketing_consent: true },
        review_request_log: null,
      }
      const q = {
        select: () => q, eq: () => q, gte: () => q, limit: () => q,
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
        insert: (_r: unknown) => table === 'review_request_log'
          ? Promise.resolve({ error: { message: 'insert failed' } })
          : { then: (res: (v: unknown) => void) => res({ error: null }) },
      }
      return q
    })
    const res = await post({ authorization: 'Bearer test-cron-secret' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(errSpy.mock.calls.some(c => String(c[0]).includes('review_request_log insert failed'))).toBe(true)
    errSpy.mockRestore()
  })

  it('pos/sales sends the secret and still does not await the call', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const src = readFileSync(join(__dirname, '../../pos/sales/route.ts'), 'utf8')
    const i = src.indexOf('/api/reviews/auto-request')
    expect(i).toBeGreaterThan(-1)
    const call = src.slice(src.lastIndexOf('\n', i), i + 400)
    expect(call).toContain('Bearer ${process.env.CRON_SECRET')
    expect(call).not.toMatch(/await\s+fetch/)
    expect(call).toContain('.catch(() => {})')
  })
})
