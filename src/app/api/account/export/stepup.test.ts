// AUTH-HARDEN-1 P3 — the full-data export needs a fresh step-up, checked before the rate limit.
import { describe, it, expect, vi } from 'vitest'

const h = vi.hoisted(() => ({ adminTouched: 0 }))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'o@x' } }, error: null }) } }),
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => { h.adminTouched++; throw new Error('should not query') } } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/aria/customer-pii', () => ({ decryptCustomerPII: (x: unknown) => x }))
vi.mock('@/lib/security/export-watch', () => ({ recordDataExport: async () => undefined }))
vi.mock('@/lib/owner-app/decisions', () => ({ verifyStepupToken: () => false }))

import { GET } from './route'

describe('GET /api/account/export', () => {
  it('without a valid step-up → 428, and the rate-limit row is never read (no export burned)', async () => {
    const res = await (GET as unknown as (r: Request) => Promise<Response>)(new Request('https://ariaos.site/api/account/export'))
    expect(res.status).toBe(428)
    expect(await res.json()).toEqual({ error: 'step_up_required' })
    expect(h.adminTouched).toBe(0)
  })
})
