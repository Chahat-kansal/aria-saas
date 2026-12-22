// EXTERNAL-1 — one number saved twice still opens (the newest one).
import { expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ calls: [] as unknown[][], error: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  const q: Record<string, unknown> = {}
  for (const k of ['select', 'eq', 'order', 'limit']) q[k] = (...a: unknown[]) => { if (t === 'pos_parcel_tracking') h.calls.push([k, ...a]); return q }
  q.maybeSingle = async () => t !== 'pos_parcel_tracking' ? { data: { name: 'Shop' }, error: null }
    : h.error ? { data: null, error: h.error } : h.calls.some(c => c[0] === 'limit' && c[1] === 1) ? { data: { tracking_number: 'T', status: 'delivered', recipient_name: 'Priya' }, error: null } : { data: null, error: { message: 'multiple rows' } }
  return q
} } }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: true }), tooManyRequests: () => null, clientIp: () => '1' }))
import { GET } from './route'
const get = () => GET(new Request('http://x') as never, { params: { tracking_number: 'T' } } as never)
it('opens the newest, without the receiver\'s name', async () => {
  const r = await get(); const t = await r.text()
  expect(r.status).toBe(200); expect(t).toContain('delivered'); expect(t).not.toContain('Priya')
})
it('a failed lookup is not "not found"', async () => { h.error = { message: 'x' }; expect((await get()).status).toBe(503) })
