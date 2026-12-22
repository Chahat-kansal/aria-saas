// EXTERNAL-1 — "I have paid" on the customer's invoice. The update named a column that does not exist, the
// database refused it, and the page said "Payment received". The fake table below refuses unknown columns too.
import { beforeEach, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ inv: {} as Record<string, unknown>, writes: [] as Array<[string, Record<string, unknown>]>, fail: false }))
const COLS = ['id', 'business_id', 'invoice_number', 'status', 'signature_token', 'updated_at', 'viewed_at', 'paid_at', 'notes']
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  let err: { message: string } | null = null
  const q: Record<string, unknown> = {}
  q.select = () => q; q.eq = () => q
  q.maybeSingle = async () => ({ data: h.inv, error: null })
  const w = (v: Record<string, unknown>) => {
    const bad = t === 'invoices' ? Object.keys(v).find(k => !COLS.includes(k)) : undefined
    if (bad || h.fail) err = { message: 'column ' + bad + ' does not exist' }
    q.then = (ok: (x: unknown) => unknown) => { if (!err) h.writes.push([t, v]); return Promise.resolve({ data: null, error: err }).then(ok) }
    return q
  }
  q.update = w; q.insert = w
  return q
} } }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
import { POST } from './[id]/paid/route'
const say = async (token = 'st') => { const r = await (POST as unknown as (a: Request, b: unknown) => Promise<Response>)(new Request('http://x', { method: 'POST', body: JSON.stringify({ method: 'cash', signature_token: token }) }), { params: { id: 'i' } }); await new Promise(r => setTimeout(r)); return { status: r.status, body: await r.json() } }
beforeEach(() => { h.inv = { id: 'i', business_id: 'b', invoice_number: 'INV-7', status: 'sent', signature_token: 'st' }; h.writes = []; h.fail = false })

it('really moves the invoice to "waiting for the owner" and tells the owner how it was paid', async () => {
  expect(await say()).toEqual({ status: 200, body: { ok: true } })
  expect(h.writes[0]).toEqual(['invoices', { status: 'pending_payment_confirm', updated_at: expect.any(String) }])
  expect(h.writes[1]).toEqual(['activity_log', expect.objectContaining({ business_id: 'b', description: expect.stringContaining('INV-7 is paid by cash') })])
})
it('a refused save is an error, never "thank you"', async () => { h.fail = true; expect((await say()).status).toBe(500) })
it('a wrong token is not found; a cancelled invoice cannot be paid', async () => {
  expect((await say('x')).status).toBe(404)
  h.inv.status = 'voided'
  expect((await say()).status).toBe(409); expect(h.writes).toEqual([])
})
