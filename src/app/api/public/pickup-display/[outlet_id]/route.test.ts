// EXTERNAL-1 — the pickup screen: it asked for orders with an outlet, and no order had one.
import { beforeEach, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ outlet: null as unknown, calls: [] as unknown[][] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  const q: Record<string, unknown> = {}
  for (const k of ['select', 'eq', 'in', 'gte', 'or', 'order', 'limit']) q[k] = (...a: unknown[]) => { if (t === 'pos_online_orders') h.calls.push([k, ...a]); return q }
  q.maybeSingle = async () => ({ data: t === 'pos_outlets' ? h.outlet : { name: 'Sip', timezone: 'Australia/Melbourne' }, error: null })
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: '1', order_number: 'A', customer_name: 'Priya Natarajan', status: 'ready' }], error: null }).then(ok)
  return q
} } }))
import { GET } from './route'
const ID = 'f52d463c-ce43-4fbd-86a6-f9a70648fe56'
const get = async (id = ID) => { const r = await GET(new Request('http://x'), { params: { outlet_id: id } }); return { status: r.status, body: await r.json() } }
beforeEach(() => { h.calls = []; h.outlet = { id: ID, business_id: 'b', is_default: true } })

it('the main outlet also shows orders with no outlet, inside its own business, first names only', async () => {
  const r = await get()
  expect(r.body.orders[0].customer_name).toBe('Priya')
  expect(h.calls).toContainEqual(['eq', 'business_id', 'b'])
  expect(h.calls).toContainEqual(['or', `outlet_id.eq.${ID},outlet_id.is.null`])
  expect((h.calls.find(c => c[0] === 'in')![2] as string[])).toContain('accepted')
})
it('a second outlet shows only its own', async () => {
  h.outlet = { id: ID, business_id: 'b', is_default: false }
  await get()
  expect(h.calls).toContainEqual(['eq', 'outlet_id', ID]); expect(h.calls.some(c => c[0] === 'or')).toBe(false)
})
it('a wrong link says so', async () => {
  h.outlet = null
  expect((await get()).status).toBe(404); expect((await get('nope')).status).toBe(404)
})
