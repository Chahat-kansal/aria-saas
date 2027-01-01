import { beforeEach, describe, expect, it, vi } from 'vitest'
// M222 — handing over an order with 18+ goods, through the real routes. Mutation: take the check out of the order route and "not before" goes red.
const T: Record<string, any[]> = {}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  const rows = () => (T[t] ??= []), f: Array<(r: any) => boolean> = []; let patch: any = null, made: any = null, one = false, down = false
  const q: any = {
    select: () => q, limit: () => q, range: () => q, order: (_: string, o?: { ascending?: boolean }) => { if (o?.ascending === false) down = true; return q },
    eq: (k: string, v: unknown) => { f.push(r => r[k] === v); return q }, in: (k: string, v: unknown[]) => { f.push(r => v.includes(r[k])); return q }, gte: (k: string, v: string) => { f.push(r => r[k] >= v); return q }, lt: (k: string, v: string) => { f.push(r => r[k] < v); return q },
    update: (p: any) => { patch = p; return q }, insert: (p: any) => { made = { id: `${t}-${rows().length}`, created_at: new Date(Date.now() + rows().length).toISOString(), ...p }; rows().push(made); return q },
    maybeSingle: () => { one = true; return q }, single: () => { one = true; return q },
    then: (ok: any, no: any) => { let hit = made ? [made] : rows().filter(r => f.every(x => x(r))); if (patch) hit.forEach(r => Object.assign(r, patch)); if (down) hit = [...hit].reverse(); return Promise.resolve({ data: one ? hit[0] ?? null : hit, error: null, count: hit.length }).then(ok, no) },
  }
  return q
} } }))
vi.mock('@/lib/api/with-error-capture', async () => {
  const { supabaseAdmin } = await import('@/lib/supabase-admin')
  return { withErrorCapture: (_: string, h: unknown) => h, withBusinessContext: (_: string, h: any) => (req: Request, c: unknown) => h(req, c, { supabase: supabaseAdmin, userId: 'staff', businessId: 'b1' }) }
})
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))
const wine = { product_name: 'Shiraz', age_restricted: true }, chips = { product_name: 'Chips' }
beforeEach(() => { for (const k of Object.keys(T)) delete T[k]; T.pos_online_orders = [{ id: 'o1', business_id: 'b1', order_number: 'ONL-1', status: 'ready', items: [wine], fulfillment_type: 'delivery', delivery_address: '5 High St Altona VIC 3018', created_at: new Date(Date.now() - 60000).toISOString(), sale_id: 's1' }]; T.pos_sales = [{ id: 's1', business_id: 'b1' }] })
const age = async (body: unknown, id = 'o1') => { const { POST } = await import('@/app/api/pos/online-orders/[id]/age/route'); const r = await (POST as any)(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), { params: { id } }); return { status: r.status, body: await r.json() } }
const done = async () => { const { PATCH } = await import('@/app/api/pos/online-orders/[id]/route'); return (await (PATCH as any)(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) }), { params: { id: 'o1' } })).status }

describe('handing over an order with 18+ goods', () => {
  it('not before ID was checked; then it is, and the sale says so', async () => {
    expect(await done()).toBe(409); expect(T.pos_online_orders[0].status).toBe('ready')
    expect((await age({ result: 'checked' })).status).toBe(200)
    expect(T.pos_sales[0].age_verified).toBe(true)
    expect(await done()).toBe(200); expect(T.pos_online_orders[0].status).toBe('completed')
  })
  it('a refusal needs a reason, and keeps what the regulator asks for and nothing about the person', async () => {
    expect((await age({ result: 'refused' })).status).toBe(400)
    expect((await age({ result: 'refused', reason: 'no_id' })).body.hand).toMatchObject({ result: 'refused', reason: 'No ID, or not one that counts' })
    expect(T.pos_audit_log[0]).toMatchObject({ action: 'age_refused', reason_code: 'no_id', metadata: { where: 'delivery', postcode: '3018', order_number: 'ONL-1', items: ['Shiraz'] } })
    expect(await done()).toBe(409)
    T.pos_online_orders[0].items = [wine, chips]; expect(await done()).toBe(200)
    const { refusals } = await import('./age-store')
    expect((await refusals('b1', '2020-01-01', '2100-01-01'))).toMatchObject({ rows: [{ why: 'No ID, or not one that counts', where: 'At the door', postcode: '3018', order: 'ONL-1' }], delivered: 1 })
  })
  it('another shop\'s order cannot be touched, and an order with nothing 18+ is as it was', async () => {
    T.pos_online_orders[0].business_id = 'b2'; expect((await age({ result: 'checked' })).status).toBe(404)
    Object.assign(T.pos_online_orders[0], { business_id: 'b1', items: [chips] }); expect(await done()).toBe(200)
  })
  it('a till that sends the same refusal twice is on the list once', async () => {
    const { POST } = await import('@/app/api/pos/age-refusals/route'), at = new Date(Date.now() - 3600_000).toISOString()
    for (let i = 0; i < 2; i++) expect((await (POST as any)(new Request('http://x', { method: 'POST', body: JSON.stringify({ ref: 'r1', at, why: 'under_18', items: ['Lager'], business_id: 'b1' }) }), {})).status).toBe(201)
    const { refusals } = await import('./age-store')
    expect((await refusals('b1', '2020-01-01', '2100-01-01')).rows).toMatchObject([{ at, why: 'Under 18', where: 'At the till', items: ['Lager'] }])
  })
})
